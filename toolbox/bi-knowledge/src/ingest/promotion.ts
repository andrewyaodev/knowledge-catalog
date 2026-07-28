import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";

import { pageFrontmatterSchema, type PageFrontmatter, type SectionName } from "../contracts.js";
import { scanUnsafeContent } from "../safety.js";
import { assertReopenedEnvelopeMatchesMarkdown } from "./conversion.js";
import { sourceEnvelopeSchema, type SourceStatus } from "./contracts.js";
import type { DuplicateCandidate } from "./duplicates.js";
import type { JsonlIngestRegistry } from "./registry.js";

/**
 * Ingest snapshots, registry events and duplicate-detection evidence are
 * never trusted domain content by themselves -- they are the *evidence*
 * a human reviewer relies on to decide whether a page should be promoted.
 * Everything in this module produces reviewable proposal files under
 * `ingest/batches/<ingestId>/promotion/`; it never writes into
 * `domains/` and never mutates the governed catalog directly. A human
 * (or an explicit, separate promotion-apply step outside this module)
 * always has to act on the proposal before it becomes authoritative.
 */

export type SourceReferenceFrontmatter = Extract<PageFrontmatter, { type: "source-reference" }>;
export type BusinessPageFrontmatter = Exclude<PageFrontmatter, SourceReferenceFrontmatter>;
export type PromotableSection = Exclude<SectionName, "references">;

export interface PromotionEvidence {
  providerStatus: "verified" | "provider_changed" | "provider_unavailable" | "provider_unverifiable";
  warnings: readonly string[];
  uncertainties: readonly string[];
  duplicateDecisions: readonly DuplicateCandidate[];
}

/**
 * Maps exactly one page-declared source (`page.sources[i]`) to the
 * specific, durable snapshot the caller claims was accepted for it: the
 * source's id, the accepted source-version's id, and (implicitly, via
 * `verifyAcceptedSnapshot`) the on-disk envelope/markdown snapshot that
 * those ids resolve to under `<repositoryRoot>/ingest/snapshots`. This is
 * the only representation of "this source's content was accepted" that
 * `buildPromotionProposal` will act on; a caller-supplied boolean flag is
 * never sufficient on its own -- every entry here is independently
 * re-verified against the real envelope, snapshot and registry history.
 */
export interface AcceptedSnapshotEvidence {
  sourceId: string;
  sourceVersionId: string;
}

export interface PromotionProposalInput {
  repositoryRoot: string;
  ingestId: string;
  domainId: string;
  section: PromotableSection;
  page: BusinessPageFrontmatter;
  body: string;
  evidence: PromotionEvidence;
  sourceReferences: readonly SourceReferenceFrontmatter[];
  acceptedSnapshots: readonly AcceptedSnapshotEvidence[];
  registry: JsonlIngestRegistry;
}

export interface PromotionProposalResult {
  proposedPath: string;
  referencePaths: readonly string[];
  reviewPath: string;
}

/**
 * The on-disk, snake_case shape a `duplicate_decisions` entry is
 * persisted as inside a review document. This is a deliberate,
 * explicit DTO rather than a direct serialization of the internal,
 * camelCase {@link DuplicateCandidate} shape used elsewhere in the
 * ingest pipeline: the on-disk schema is a stable contract that
 * downstream tooling (and human reviewers editing the JSON by hand)
 * can rely on regardless of internal refactors, and it is what
 * {@link validatePromotionProposal} actually validates against.
 */
export interface PersistedDuplicateDecision {
  source_id: string;
  kind: DuplicateCandidate["kind"];
  evidence: readonly string[];
  sim_hash_distance: number | null;
  human_classification: string | null;
}

export interface PromotionReviewDocument {
  schema_version: "1.0";
  ingest_id: string;
  domain_id: string;
  section: PromotableSection;
  knowledge_id: string;
  source_reference_knowledge_ids: readonly string[];
  source_version_ids: readonly string[];
  duplicate_decisions: readonly PersistedDuplicateDecision[];
  provider_status: PromotionEvidence["providerStatus"];
  warnings: readonly string[];
  uncertainties: readonly string[];
  owner: string;
  reviewer_group: readonly string[];
  proposed_at: string;
}

export interface PromotionValidationResult {
  valid: boolean;
  issues: readonly string[];
}

/**
 * The authoritative, on-disk contract for a persisted `*.review.json`
 * file. This is intentionally owned by this module (not the CLI, which
 * only reads/writes proposal files but never invents their shape) so
 * every consumer -- `ingest-propose`'s idempotent-retry detection,
 * `ingest-validate`'s evidence-graph reconciliation, and any future
 * tooling -- parses exactly the same schema `buildPromotionProposal`
 * itself writes.
 */
export const promotableSectionSchema = z.enum(["concepts", "processes", "rules", "events"]);
export const promotionProviderStatusSchema = z.enum([
  "verified",
  "provider_changed",
  "provider_unavailable",
  "provider_unverifiable",
]);

export const persistedDuplicateDecisionSchema = z.strictObject({
  source_id: z.string(),
  kind: z.enum(["already-ingested", "new-version", "format-variant", "possible-duplicate"]),
  evidence: z.array(z.string()),
  sim_hash_distance: z.number().nullable(),
  human_classification: z.string().nullable(),
});

export const promotionReviewDocumentSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  ingest_id: z.string(),
  domain_id: z.string(),
  section: promotableSectionSchema,
  knowledge_id: z.string(),
  source_reference_knowledge_ids: z.array(z.string()),
  source_version_ids: z.array(z.string()),
  duplicate_decisions: z.array(persistedDuplicateDecisionSchema),
  provider_status: promotionProviderStatusSchema,
  warnings: z.array(z.string()),
  uncertainties: z.array(z.string()),
  owner: z.string(),
  reviewer_group: z.array(z.string()),
  proposed_at: z.string(),
});

/**
 * An injectable seam over the small set of filesystem operations
 * `buildPromotionProposal` performs when writing a proposal set. Callers
 * (in particular, tests) may supply a partial override -- for example to
 * make exactly one write fail on a specific path -- while every other
 * operation continues to use the real filesystem via
 * {@link defaultPromotionProposalIO}. This exists purely to let tests
 * deterministically prove the rollback behaviour required by M1 without
 * any mutable module-level/global state.
 */
export interface PromotionProposalIO {
  mkdir(directoryPath: string): Promise<void>;
  writeFile(destinationPath: string, data: string, encoding: BufferEncoding): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  readFile(sourcePath: string, encoding: BufferEncoding): Promise<string>;
  rm(targetPath: string): Promise<void>;
}

const defaultPromotionProposalIO: PromotionProposalIO = Object.freeze({
  async mkdir(directoryPath: string): Promise<void> {
    await mkdir(directoryPath, { recursive: true });
  },
  async writeFile(destinationPath: string, data: string, encoding: BufferEncoding): Promise<void> {
    await writeFile(destinationPath, data, encoding);
  },
  async rename(oldPath: string, newPath: string): Promise<void> {
    await rename(oldPath, newPath);
  },
  async readFile(sourcePath: string, encoding: BufferEncoding): Promise<string> {
    return readFile(sourcePath, encoding);
  },
  async rm(targetPath: string): Promise<void> {
    await rm(targetPath, { force: true, recursive: false });
  },
});

const INGEST_ID_RE = /^ingest:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SOURCE_ID_RE = /^source:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SOURCE_VERSION_ID_RE =
  /^source-version:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DOMAIN_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROMOTABLE_SECTIONS: readonly PromotableSection[] = ["concepts", "processes", "rules", "events"];

/**
 * Lifecycle statuses (see `sourceStatuses` in `./contracts.js`) under
 * which a source version's accepted snapshot is durable enough to be
 * referenced by a promotion proposal. This is an explicit allow-list,
 * not merely "everything except a deny-list": any status not named here
 * is refused, including ones that mean the source was rejected outright
 * (`failed`, `discarded`, `deferred`) or superseded (`promoted`).
 * `converted` and `already-ingested` are included so a source's very
 * first proposal remains possible before/without an explicit
 * `needs-review` transition being recorded. `promotion-proposed` is
 * included so a source already cited by one accepted proposal can still
 * be legitimately cited by a second, different proposal -- for example
 * two business pages that both need the same source reference. The CLI
 * layer (`reconcilePromotionProposedEvents` in `cli.ts`) is responsible
 * for not emitting a duplicate `promotion-proposed` lifecycle event when
 * a source version is already at that status; this allow-list only
 * governs whether new review/page/reference content may be *written*.
 */
export const PROMOTION_ELIGIBLE_STATUSES: ReadonlySet<SourceStatus> = new Set([
  "needs-review",
  "already-ingested",
  "converted",
  "promotion-proposed",
]);

export function idSuffix(knowledgeId: string): string {
  const colonIndex = knowledgeId.indexOf(":");
  return colonIndex === -1 ? knowledgeId : knowledgeId.slice(colonIndex + 1);
}

export interface ProposalPaths {
  ingestRoot: string;
  sectionDir: string;
  reviewDir: string;
  referencesDir: string;
  proposedPath: string;
  reviewPath: string;
  referencePaths: readonly string[];
}

/**
 * Computes the exact, deterministic on-disk paths a proposal for
 * `knowledgeId` resolves to, without touching the filesystem.
 * `buildPromotionProposal` itself resolves paths through this function
 * so that any caller needing to detect an *idempotent retry* of an
 * already-written proposal -- before deciding whether it is even safe to
 * call `buildPromotionProposal` again, which refuses to overwrite an
 * existing proposal file -- can compute the identical paths without
 * duplicating this path-construction logic.
 */
export function resolveProposalPaths(input: {
  repositoryRoot: string;
  ingestId: string;
  domainId: string;
  section: PromotableSection;
  knowledgeId: string;
  sourceKnowledgeIdsInOrder: readonly string[];
}): ProposalPaths {
  const ingestRoot = path.join(input.repositoryRoot, "ingest");
  const proposedPagesRoot = path.join(
    ingestRoot,
    "batches",
    idSuffix(input.ingestId),
    "promotion",
    "proposed-pages",
  );
  const sectionDir = path.join(proposedPagesRoot, "domains", input.domainId, input.section);
  const referencesDir = path.join(proposedPagesRoot, "references");
  const reviewDir = path.join(proposedPagesRoot, "domains", input.domainId, "review", input.section);

  const pageFileName = `${idSuffix(input.knowledgeId)}.md`;
  const reviewFileName = `${idSuffix(input.knowledgeId)}.review.json`;

  return {
    ingestRoot,
    sectionDir,
    reviewDir,
    referencesDir,
    proposedPath: path.join(sectionDir, pageFileName),
    reviewPath: path.join(reviewDir, reviewFileName),
    referencePaths: input.sourceKnowledgeIdsInOrder.map((knowledgeId) =>
      path.join(referencesDir, `${idSuffix(knowledgeId)}.md`),
    ),
  };
}

/**
 * Resolves the real (symlink-free) path of `candidate` if it exists, or
 * of its nearest existing ancestor otherwise, walking upward via
 * `path.dirname` until an ancestor is found (or the filesystem root is
 * reached). Never throws merely because `candidate` itself does not
 * exist yet -- proposal paths routinely don't, since this module creates
 * them -- only a genuine I/O error other than `ENOENT` propagates.
 */
export async function resolveNearestExistingRealPath(candidate: string): Promise<string> {
  let current = candidate;
  for (;;) {
    try {
      return await realpath(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return current;
    }
    current = parent;
  }
}

/**
 * Resolves `candidatePath` and confirms it falls strictly within `root`
 * before any caller is allowed to write it. Beyond the syntactic
 * relative-path check (which alone is enough to catch `../` traversal in
 * a caller-supplied id), this also resolves the real, symlink-free path
 * of whichever existing ancestor is nearest to `candidatePath` and
 * rejects when that real path has escaped outside `root`'s own real
 * path. This specifically catches an intermediate directory (for example
 * `ingest/batches`) that has itself been replaced by a symlink pointing
 * outside the managed root: a purely syntactic check can never see that,
 * because `path.resolve` never touches the filesystem.
 */
export async function assertWithinRoot(candidatePath: string, root: string, label: string): Promise<void> {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidatePath);
  const relative = path.relative(resolvedRoot, resolved);

  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write ${label} outside the managed proposal root: ${candidatePath}`);
  }

  let realRoot: string;
  try {
    realRoot = await realpath(resolvedRoot);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      // The managed root does not exist on disk yet, so nothing could
      // have been redirected out from underneath it.
      return;
    }
    throw error;
  }

  const realCandidateAncestor = await resolveNearestExistingRealPath(resolved);
  const realRelative = path.relative(realRoot, realCandidateAncestor);
  if (realRelative !== "" && (realRelative.startsWith("..") || path.isAbsolute(realRelative))) {
    throw new Error(
      `Refusing to write ${label}: an intermediate directory resolves outside the managed proposal root through a symlink: ${candidatePath}`,
    );
  }
}

async function assertNoCaseInsensitiveCollision(directory: string, fileName: string): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  const targetLower = fileName.toLowerCase();
  for (const entry of entries) {
    if (entry.toLowerCase() === targetLower) {
      throw new Error(
        `Refusing to overwrite an existing proposal file (collision) at ${path.join(directory, entry)}`,
      );
    }
  }
}

async function listMarkdownFiles(directory: string): Promise<string[]> {
  const results: string[] = [];
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return results;
    }
    throw error;
  }

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listMarkdownFiles(entryPath)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      results.push(entryPath);
    }
  }
  return results;
}

/**
 * Reads every already-governed page under `<repositoryRoot>/domains` and
 * returns the set of knowledge ids already in use there, purely to
 * detect id collisions before writing a proposal. This function only
 * reads `domains/`; nothing in this module ever writes to it.
 */
async function collectGovernedKnowledgeIds(repositoryRoot: string): Promise<Set<string>> {
  const domainsRoot = path.join(repositoryRoot, "domains");
  const knowledgeIds = new Set<string>();

  for (const markdownPath of await listMarkdownFiles(domainsRoot)) {
    const raw = await readFile(markdownPath, "utf8");
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
    if (!match) {
      continue;
    }
    const idMatch = /^knowledge_id:\s*(.+)$/m.exec(match[1]!);
    if (idMatch) {
      knowledgeIds.add(idMatch[1]!.trim());
    }
  }

  return knowledgeIds;
}

async function readDomainReviewers(repositoryRoot: string, domainId: string): Promise<readonly string[]> {
  const manifestPath = path.join(repositoryRoot, "domains", domainId, "domain.yaml");
  try {
    const raw = await readFile(manifestPath, "utf8");
    const manifest = parseYaml(raw) as { reviewers?: readonly string[] };
    return manifest.reviewers ?? [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function orderedPageFrontmatter(frontmatter: PageFrontmatter): Record<string, unknown> {
  const { ...rest } = frontmatter as Record<string, unknown>;
  return rest;
}

function serializeMarkdownPage(frontmatter: Record<string, unknown>, body: string): string {
  const yaml = stringifyYaml(frontmatter).trimEnd();
  return `---\n${yaml}\n---\n\n${body.trimEnd()}\n`;
}

/**
 * Writes `content` to `destinationPath` via a temp-file-then-rename, then
 * reopens the destination and byte-compares it against `content` before
 * returning -- catching any write/rename corruption immediately rather
 * than trusting the write call's own success.
 */
async function writeAtomicallyAndVerify(
  destinationPath: string,
  content: string,
  io: PromotionProposalIO,
): Promise<void> {
  const directory = path.dirname(destinationPath);
  await io.mkdir(directory);
  const tempPath = path.join(directory, `.${path.basename(destinationPath)}-${randomUUID()}.tmp`);

  try {
    await io.writeFile(tempPath, content, "utf8");
    await io.rename(tempPath, destinationPath);

    const reopened = await io.readFile(destinationPath, "utf8");
    if (reopened !== content) {
      throw new Error(
        `Reopened proposal file at ${destinationPath} does not match the content that was written`,
      );
    }
  } catch (error) {
    // Best-effort cleanup: the temp file may or may not exist depending on
    // which step failed (e.g. it is already gone once rename succeeds), and
    // surfacing the original error takes priority over a cleanup failure.
    try {
      await io.rm(tempPath);
    } catch {
      // ignore
    }
    throw error;
  }
}

/**
 * Writes a source-reference proposal file, or -- when a file already
 * exists at `referencePath` -- reopens and byte-compares it against the
 * content this call would otherwise have written. Identical content is
 * reused untouched, because a different business page in the same
 * domain legitimately citing the same source is expected; differing
 * content is rejected outright, since silently overwriting or
 * duplicating another page's already-proposed evidence for the same
 * source would break traceability back to a single, unambiguous
 * reference. Returns whether this call itself created the file, so the
 * caller's rollback bookkeeping never deletes a reused reference that
 * belongs to an earlier, successful call.
 */
async function resolveOrReuseReference(
  referencePath: string,
  content: string,
  io: PromotionProposalIO,
): Promise<boolean> {
  let existing: string | undefined;
  try {
    existing = await io.readFile(referencePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  if (existing !== undefined) {
    if (existing !== content) {
      throw new Error(
        `Refusing to write a source reference that conflicts with an already-proposed reference for the same source (collision/conflict): ${referencePath}`,
      );
    }
    return false;
  }

  await writeAtomicallyAndVerify(referencePath, content, io);
  return true;
}

function assertHttpsUrl(url: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${label} must be a valid HTTPS permalink: ${url}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${label} must be an HTTPS permalink: ${url}`);
  }
}

/**
 * Confirms `providedIds` covers `declaredIds` exactly one-to-one: every
 * declared id has exactly one matching provided id, none is missing,
 * none is supplied more than once, and none targets a source that was
 * never declared on the page. `label` names what `providedIds`
 * represents (for example "source reference" or "accepted snapshot") so
 * the resulting error clearly identifies which coverage failed.
 */
function assertExactCoverage(declaredIds: readonly string[], providedIds: readonly string[], label: string): void {
  const declared = new Set(declaredIds);
  const seen = new Set<string>();

  for (const id of providedIds) {
    if (seen.has(id)) {
      throw new Error(`Duplicate ${label} supplied for the same source: ${id}`);
    }
    seen.add(id);
    if (!declared.has(id)) {
      throw new Error(`Unexpected/extra ${label} supplied for a source not declared on page.sources: ${id}`);
    }
  }

  for (const id of declared) {
    if (!seen.has(id)) {
      throw new Error(`Missing ${label} for a source declared on page.sources: ${id}`);
    }
  }
}

function toPersistedDuplicateDecision(candidate: DuplicateCandidate): PersistedDuplicateDecision {
  return {
    source_id: candidate.sourceId,
    kind: candidate.kind,
    evidence: candidate.evidence,
    sim_hash_distance: candidate.simHashDistance,
    human_classification: candidate.humanClassification,
  };
}

function scanField(value: string, label: string) {
  return scanUnsafeContent(value, label);
}

function scanEach(values: readonly string[], label: string) {
  return values.flatMap((value, index) => scanUnsafeContent(value, `${label}[${index}]`));
}

/**
 * Independently re-verifies exactly one caller-supplied
 * {@link AcceptedSnapshotEvidence} entry against the actual, durable
 * ingest evidence on disk and in the registry. This is the only trust
 * boundary a promotion proposal is allowed to cross for "this source's
 * content was accepted": a caller-supplied boolean, or the mere
 * syntactic shape of an id, is never sufficient on its own. Concretely,
 * this: validates both ids' formats; resolves the snapshot directory
 * under `<repositoryRoot>/ingest/snapshots` and confirms it stays inside
 * that root; reads and parses the real `SourceEnvelope`; confirms its
 * `source_id`/`source_version_id` match the supplied evidence; reopens
 * the accepted markdown snapshot and re-verifies its hash/fingerprint
 * against the envelope via the existing conversion-time verifier; and
 * confirms the registry's actual latest recorded lifecycle status for
 * this exact source version currently permits a promotion proposal.
 */
async function verifyAcceptedSnapshot(
  repositoryRoot: string,
  evidence: AcceptedSnapshotEvidence,
  registry: JsonlIngestRegistry,
): Promise<void> {
  if (!SOURCE_ID_RE.test(evidence.sourceId)) {
    throw new Error(`acceptedSnapshots entry has an unrecognized source id format: ${evidence.sourceId}`);
  }
  if (!SOURCE_VERSION_ID_RE.test(evidence.sourceVersionId)) {
    throw new Error(
      `acceptedSnapshots entry has an unrecognized source version id format: ${evidence.sourceVersionId}`,
    );
  }

  const snapshotsRoot = path.resolve(path.join(repositoryRoot, "ingest", "snapshots"));
  const snapshotDir = path.resolve(
    path.join(snapshotsRoot, idSuffix(evidence.sourceId), idSuffix(evidence.sourceVersionId)),
  );
  const relativeToSnapshotsRoot = path.relative(snapshotsRoot, snapshotDir);
  if (relativeToSnapshotsRoot.startsWith("..") || path.isAbsolute(relativeToSnapshotsRoot)) {
    throw new Error(
      `acceptedSnapshots entry resolves outside the managed ingest snapshots root for source: ${evidence.sourceId}`,
    );
  }

  const envelopePath = path.join(snapshotDir, "envelope.json");
  const snapshotPath = path.join(snapshotDir, "converted.md");

  let envelopeRaw: string;
  try {
    envelopeRaw = await readFile(envelopePath, "utf8");
  } catch {
    throw new Error(
      `No accepted snapshot was found on disk (not found) for source ${evidence.sourceId} at version ${evidence.sourceVersionId}`,
    );
  }

  const envelope = sourceEnvelopeSchema.parse(JSON.parse(envelopeRaw));

  if (envelope.source_id !== evidence.sourceId) {
    throw new Error(
      `Accepted snapshot envelope's source_id does not match the supplied evidence (mismatch): ${envelopePath}`,
    );
  }
  if (envelope.source_version_id !== evidence.sourceVersionId) {
    throw new Error(
      `Accepted snapshot envelope's source_version_id does not match the supplied evidence (mismatch): ${envelopePath}`,
    );
  }

  const reopenedMarkdown = await readFile(snapshotPath, "utf8");
  assertReopenedEnvelopeMatchesMarkdown(envelope, reopenedMarkdown, envelopePath);

  const events = registry
    .eventsForSource(evidence.sourceId)
    .filter((event) => event.source_version_id === evidence.sourceVersionId);
  if (events.length === 0) {
    throw new Error(
      `No registry history was found for accepted source version ${evidence.sourceVersionId} of source ${evidence.sourceId}`,
    );
  }

  const latestEvent = events[events.length - 1]!;
  if (!PROMOTION_ELIGIBLE_STATUSES.has(latestEvent.to_status)) {
    throw new Error(
      `Source version ${evidence.sourceVersionId} is not eligible for a promotion proposal from its latest registry status "${latestEvent.to_status}"`,
    );
  }
}

/**
 * Builds a reviewable promotion proposal: a governed-shaped business
 * page file, one source-reference proposal file per declared source,
 * and a review document capturing the evidence a human reviewer needs
 * to accept or reject the proposal. Nothing here is auto-merged into
 * `domains/`; every write lands under
 * `<repositoryRoot>/ingest/batches/<ingestId>/promotion/`, and a
 * separate, explicit human/apply step outside this module is always
 * required before any of it becomes authoritative.
 */
/**
 * The purely computational half of {@link buildPromotionProposal}: parses
 * and validates `input`, independently re-verifies every accepted snapshot,
 * resolves the exact on-disk paths this proposal would occupy, and
 * constructs the *complete* durable artifact set (`review`, `pageContent`,
 * `orderedReferenceContents`, `reviewContent`) this proposal would write --
 * without ever checking for a pre-existing collision or writing a single
 * byte. Shared by {@link buildPromotionProposal} itself (which performs the
 * collision check and the actual writes immediately afterward) and by
 * {@link isIdenticalPromotionProposalRetry} (which needs the exact same
 * complete artifact content to compare against whatever is already on disk,
 * and must never duplicate this construction logic to avoid the two ever
 * silently drifting apart).
 */
async function computeProposal(input: PromotionProposalInput): Promise<{
  proposalPaths: ProposalPaths;
  review: PromotionReviewDocument;
  pageContent: string;
  orderedReferenceContents: readonly string[];
  reviewContent: string;
}> {
  if (!INGEST_ID_RE.test(input.ingestId)) {
    throw new Error(`Unrecognized ingest id format: ${input.ingestId}`);
  }
  if (!DOMAIN_ID_RE.test(input.domainId)) {
    throw new Error(`Unrecognized domain id format: ${input.domainId}`);
  }
  if (!PROMOTABLE_SECTIONS.includes(input.section)) {
    throw new Error(`Unsupported promotable section: ${input.section}`);
  }

  const page = pageFrontmatterSchema.parse(input.page) as BusinessPageFrontmatter;
  if ((page as PageFrontmatter).type === "source-reference") {
    throw new Error("A business page cannot itself be of type source-reference.");
  }

  const parsedReferences: SourceReferenceFrontmatter[] = [];
  for (const raw of input.sourceReferences) {
    const parsed = pageFrontmatterSchema.parse(raw);
    if (parsed.type !== "source-reference") {
      throw new Error(`Every entry in sourceReferences must be of type source-reference: ${parsed.knowledge_id}`);
    }
    assertHttpsUrl(parsed.source_url, `sourceReferences[${parsedReferences.length}].source_url`);
    parsedReferences.push(parsed);
  }

  assertExactCoverage(page.sources, parsedReferences.map((reference) => reference.knowledge_id), "source reference");

  const unsafeIssues = [
    ...scanField(page.title, "page.title"),
    ...scanField(page.description, "page.description"),
    ...scanField(page.owner, "page.owner"),
    ...scanEach(page.aliases, "page.aliases"),
    ...scanEach(page.tags, "page.tags"),
    ...(page.resource !== undefined ? scanField(page.resource, "page.resource") : []),
    ...scanField(input.body, "body"),
    ...parsedReferences.flatMap((reference, index) => [
      ...scanField(reference.title, `sourceReferences[${index}].title`),
      ...scanField(reference.description, `sourceReferences[${index}].description`),
      ...scanField(reference.owner, `sourceReferences[${index}].owner`),
      ...scanField(reference.classification, `sourceReferences[${index}].classification`),
      ...scanEach(reference.aliases, `sourceReferences[${index}].aliases`),
      ...scanEach(reference.tags, `sourceReferences[${index}].tags`),
      ...scanField(reference.source_url, `sourceReferences[${index}].source_url`),
    ]),
    ...scanEach(input.evidence.warnings, "evidence.warnings"),
    ...scanEach(input.evidence.uncertainties, "evidence.uncertainties"),
    ...input.evidence.duplicateDecisions.flatMap((decision, index) =>
      scanEach(decision.evidence, `evidence.duplicateDecisions[${index}].evidence`),
    ),
  ];
  if (unsafeIssues.length > 0) {
    throw new Error(
      `Refusing to write a promotion proposal containing unsafe content: ${unsafeIssues
        .map((issue) => `${issue.path} (${issue.code})`)
        .join(", ")}`,
    );
  }

  assertExactCoverage(
    page.sources,
    input.acceptedSnapshots.map((evidence) => evidence.sourceId),
    "accepted snapshot",
  );

  const evidenceBySourceId = new Map(input.acceptedSnapshots.map((evidence) => [evidence.sourceId, evidence]));
  const orderedSourceVersionIds: string[] = [];
  for (const sourceId of page.sources) {
    const evidence = evidenceBySourceId.get(sourceId)!;
    await verifyAcceptedSnapshot(input.repositoryRoot, evidence, input.registry);
    orderedSourceVersionIds.push(evidence.sourceVersionId);
  }

  const existingKnowledgeIds = await collectGovernedKnowledgeIds(input.repositoryRoot);
  if (existingKnowledgeIds.has(page.knowledge_id)) {
    throw new Error(`Knowledge ID collision with an already governed page: ${page.knowledge_id}`);
  }
  for (const reference of parsedReferences) {
    if (existingKnowledgeIds.has(reference.knowledge_id)) {
      throw new Error(`Knowledge ID collision with an already governed page: ${reference.knowledge_id}`);
    }
  }

  const referenceBySourceId = new Map(parsedReferences.map((reference) => [reference.knowledge_id, reference]));

  const proposalPaths = resolveProposalPaths({
    repositoryRoot: input.repositoryRoot,
    ingestId: input.ingestId,
    domainId: input.domainId,
    section: input.section,
    knowledgeId: page.knowledge_id,
    sourceKnowledgeIdsInOrder: page.sources,
  });
  const { ingestRoot, proposedPath, reviewPath, referencePaths: orderedReferencePaths } = proposalPaths;

  await assertWithinRoot(proposedPath, ingestRoot, "proposal page file");
  await assertWithinRoot(reviewPath, ingestRoot, "proposal review file");
  for (const referencePath of orderedReferencePaths) {
    await assertWithinRoot(referencePath, ingestRoot, "proposal source-reference file");
  }

  const reviewerGroup = await readDomainReviewers(input.repositoryRoot, input.domainId);

  const review: PromotionReviewDocument = {
    schema_version: "1.0",
    ingest_id: input.ingestId,
    domain_id: input.domainId,
    section: input.section,
    knowledge_id: page.knowledge_id,
    source_reference_knowledge_ids: page.sources,
    source_version_ids: orderedSourceVersionIds,
    duplicate_decisions: input.evidence.duplicateDecisions.map(toPersistedDuplicateDecision),
    provider_status: input.evidence.providerStatus,
    warnings: input.evidence.warnings,
    uncertainties: input.evidence.uncertainties,
    owner: page.owner,
    reviewer_group: reviewerGroup,
    proposed_at: new Date().toISOString(),
  };

  const pageContent = serializeMarkdownPage(orderedPageFrontmatter(page), input.body);
  const orderedReferenceContents = page.sources.map((sourceId) => {
    const reference = referenceBySourceId.get(sourceId)!;
    return serializeMarkdownPage(orderedPageFrontmatter(reference), reference.description);
  });
  const reviewContent = `${JSON.stringify(review, null, 2)}\n`;

  return { proposalPaths, review, pageContent, orderedReferenceContents, reviewContent };
}

export async function buildPromotionProposal(
  input: PromotionProposalInput,
  io: Partial<PromotionProposalIO> = {},
): Promise<PromotionProposalResult> {
  const effectiveIo: PromotionProposalIO = { ...defaultPromotionProposalIO, ...io };

  const { proposalPaths, pageContent, orderedReferenceContents, reviewContent } = await computeProposal(input);
  const { sectionDir, reviewDir, proposedPath, reviewPath, referencePaths: orderedReferencePaths } = proposalPaths;
  const pageFileName = path.basename(proposedPath);
  const reviewFileName = path.basename(reviewPath);

  await assertNoCaseInsensitiveCollision(sectionDir, pageFileName);
  await assertNoCaseInsensitiveCollision(reviewDir, reviewFileName);

  const createdPaths: string[] = [];
  try {
    await writeAtomicallyAndVerify(proposedPath, pageContent, effectiveIo);
    createdPaths.push(proposedPath);

    const resultReferencePaths: string[] = [];
    for (let index = 0; index < orderedReferencePaths.length; index += 1) {
      const referencePath = orderedReferencePaths[index]!;
      const referenceContent = orderedReferenceContents[index]!;
      const wasNewlyCreated = await resolveOrReuseReference(referencePath, referenceContent, effectiveIo);
      if (wasNewlyCreated) {
        createdPaths.push(referencePath);
      }
      resultReferencePaths.push(referencePath);
    }

    await writeAtomicallyAndVerify(reviewPath, reviewContent, effectiveIo);
    createdPaths.push(reviewPath);

    return { proposedPath, referencePaths: resultReferencePaths, reviewPath };
  } catch (error) {
    for (const createdPath of createdPaths.reverse()) {
      try {
        await effectiveIo.rm(createdPath);
      } catch {
        // Best-effort cleanup: surfacing the original error takes priority.
      }
    }
    throw error;
  }
}

/**
 * Reads `filePath` and returns its content, or `null` if it does not exist.
 * A genuine I/O error other than "not found" still propagates.
 */
async function readFileIfExists(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/**
 * Determines whether resubmitting `input` to `ingest-propose` is a
 * byte-identical retry of the already-durable proposal recorded by
 * `existingReview`, by independently recomputing the *complete* set of
 * durable proposal artifacts this exact input would produce -- the page
 * markdown, every source-reference markdown, and the review JSON document,
 * via the same {@link computeProposal} the real write path uses -- and
 * comparing every one of them against what is actually already on disk.
 *
 * This closes a review finding in the prior narrow retry check, which
 * compared only a handful of already-persisted review fields (ids, status
 * metadata) and could therefore report a retry as "identical" even though
 * its body, a warning, a duplicate classification, the provider status, or
 * a source reference had genuinely changed -- silently keeping stale
 * evidence authoritative while reporting success.
 *
 * `review.proposed_at` is intentionally excluded from the comparison
 * (pinned to `existingReview`'s own timestamp before comparing), since a
 * genuine retry always produces a fresh wall-clock timestamp that
 * legitimately differs -- every other field, and every other artifact's
 * complete byte content, must match exactly.
 *
 * Returns `false` (never throws merely for a mismatch) whenever any
 * expected artifact is missing from disk or differs even by one byte, so a
 * caller's own collision-guarded {@link buildPromotionProposal} call fails
 * closed afterward without ever overwriting the pre-existing evidence.
 */
export async function isIdenticalPromotionProposalRetry(
  input: PromotionProposalInput,
  existingReview: PromotionReviewDocument,
): Promise<boolean> {
  const { proposalPaths, review, pageContent, orderedReferenceContents } = await computeProposal(input);

  const comparableReview: PromotionReviewDocument = { ...review, proposed_at: existingReview.proposed_at };
  const comparableReviewContent = `${JSON.stringify(comparableReview, null, 2)}\n`;

  const [actualPageContent, actualReviewContent] = await Promise.all([
    readFileIfExists(proposalPaths.proposedPath),
    readFileIfExists(proposalPaths.reviewPath),
  ]);

  if (actualPageContent !== pageContent || actualReviewContent !== comparableReviewContent) {
    return false;
  }

  for (let index = 0; index < proposalPaths.referencePaths.length; index += 1) {
    const actualReferenceContent = await readFileIfExists(proposalPaths.referencePaths[index]!);
    if (actualReferenceContent !== orderedReferenceContents[index]) {
      return false;
    }
  }

  return true;
}

export function validatePromotionProposal(review: PromotionReviewDocument): PromotionValidationResult {
  const issues: string[] = [];

  if (review.reviewer_group.length === 0) {
    issues.push("Proposal has no assigned domain reviewer group.");
  }
  if (review.source_version_ids.length === 0) {
    issues.push("Proposal has no supporting source-version evidence.");
  }
  for (const candidate of review.duplicate_decisions) {
    if (candidate.human_classification === null) {
      issues.push(`Duplicate candidate ${candidate.source_id} has not been reviewed by a human yet.`);
    }
  }
  if (review.provider_status !== "verified" && review.warnings.length === 0) {
    issues.push(`Provider status "${review.provider_status}" is not verified but carries no surfaced warnings.`);
  }

  return { valid: issues.length === 0, issues };
}
