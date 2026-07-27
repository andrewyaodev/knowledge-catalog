import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import {
  allowedTypesBySection,
  domainManifestSchema,
  pageFrontmatterSchema,
  type PageFrontmatter,
  type SectionName,
} from "../contracts.js";
import { parseFrontmatter } from "../frontmatter.js";
import { scanUnsafeContent } from "../safety.js";
import type { DuplicateCandidate } from "./duplicates.js";

/** The narrowed member of {@link PageFrontmatter} that carries the source-reference-only fields (`source_url`, `captured_on`, `classification`). */
export type SourceReferenceFrontmatter = Extract<PageFrontmatter, { type: "source-reference" }>;

/** Every other page shape a promotion proposal may add: a business page never carries source-reference fields. */
export type BusinessPageFrontmatter = Exclude<PageFrontmatter, SourceReferenceFrontmatter>;

/**
 * The four business-content sections a single promotion proposal may
 * target. `"references"` is deliberately excluded here: every promoted
 * business page brings its own linked {@link SourceReferenceFrontmatter}
 * along automatically, so a caller never targets `"references"` directly.
 */
export type PromotableSection = Exclude<SectionName, "references">;

/**
 * The reviewable evidence a promotion proposal carries about *why* it is
 * safe to propose -- never itself the durable review decision. Every
 * field here traces back to something the ingest pipeline actually
 * observed (accepted source-version snapshots, provider verification
 * state, surfaced warnings, and each duplicate candidate's current human
 * classification): nothing is invented or inferred at promotion time.
 */
export interface PromotionEvidence {
  sourceVersionIds: readonly string[];
  providerStatus: "verified" | "provider_changed" | "provider_unavailable" | "provider_unverifiable";
  warnings: readonly string[];
  duplicateDecisions: readonly DuplicateCandidate[];
}

export interface PromotionProposalInput {
  repositoryRoot: string;
  ingestId: string;
  domainId: string;
  section: PromotableSection;
  page: BusinessPageFrontmatter;
  body: string;
  evidence: PromotionEvidence;
  sourceReference: SourceReferenceFrontmatter;
}

export interface PromotionProposalResult {
  proposedPath: string;
  referencePath: string;
  reviewPath: string;
}

/**
 * The reviewable evidence package written alongside every proposed page,
 * as durable JSON. Field names are snake_case to match this package's
 * other on-disk JSON conventions (`SourceEnvelope`, `RegistryEvent`), not
 * the camelCase in-memory {@link PromotionEvidence} shape it is built
 * from.
 */
export interface PromotionReviewDocument {
  schema_version: "1.0";
  ingest_id: string;
  domain_id: string;
  section: PromotableSection;
  knowledge_id: string;
  source_reference_knowledge_id: string;
  source_version_ids: readonly string[];
  duplicate_decisions: readonly DuplicateCandidate[];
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

const INGEST_ID_RE =
  /^ingest:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SOURCE_VERSION_ID_RE =
  /^source-version:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DOMAIN_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROMOTABLE_SECTIONS: readonly PromotableSection[] = [
  "concepts",
  "processes",
  "rules",
  "events",
];

/** Strips a `prefix:` off an id (mirrors the identically-named private helpers in `batch.ts`/`conversion.ts`) so ids are safe filesystem path segments. */
function idSuffix(prefixedId: string): string {
  const separatorIndex = prefixedId.indexOf(":");
  return separatorIndex === -1 ? prefixedId : prefixedId.slice(separatorIndex + 1);
}

/** Resolves `candidatePath` and confirms it falls strictly within `root` before any caller is allowed to write it -- defense in depth alongside the id/slug validation above, mirroring `batch.ts`'s `assertWithinStagingRoot`. */
function assertWithinRoot(candidatePath: string, root: string, label: string): void {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidatePath);
  const relative = path.relative(resolvedRoot, resolved);

  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write ${label} outside the managed proposal root: ${candidatePath}`);
  }
}

/** Rejects writing `fileName` into `directory` when an existing entry's name matches case-insensitively -- catching both an exact repeat proposal and a differently-cased collision (the latter matters on case-sensitive filesystems, where the OS itself will not stop it), so an already-written proposal is never silently overwritten. */
async function assertNoCaseInsensitiveCollision(directory: string, fileName: string): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  const target = fileName.toLowerCase();
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase() === target) {
      throw new Error(
        `Refusing to overwrite an existing proposal file (collision): ${path.join(directory, fileName)}`,
      );
    }
  }
}

/** Best-effort recursive scan of every `.md` file beneath `root`; used only to detect knowledge-ID collisions against the currently governed catalog, never to validate or otherwise trust that catalog's content. A missing directory yields an empty result rather than failing the whole proposal. */
async function listMarkdownFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        files.push(absolute);
      }
    }
  };
  await visit(root);
  return files;
}

/**
 * Collects every `knowledge_id` currently present under `repositoryRoot`'s
 * governed `domains/` tree, purely to detect a collision -- this is the
 * only way ingest evidence is ever allowed to "read" governed content: it
 * never validates, trusts, or otherwise treats those pages as anything but
 * an existing-ID signal. A page that fails to parse is skipped rather
 * than failing the whole proposal; malformed governed content is a
 * pre-existing catalog problem, not this function's concern.
 */
async function collectGovernedKnowledgeIds(repositoryRoot: string): Promise<Set<string>> {
  const files = await listMarkdownFiles(path.join(repositoryRoot, "domains"));
  const knowledgeIds = new Set<string>();

  for (const file of files) {
    try {
      const { frontmatter } = parseFrontmatter(await readFile(file, "utf8"), file);
      if (frontmatter && typeof frontmatter === "object" && "knowledge_id" in frontmatter) {
        const knowledgeId = (frontmatter as { knowledge_id?: unknown }).knowledge_id;
        if (typeof knowledgeId === "string") {
          knowledgeIds.add(knowledgeId);
        }
      }
    } catch {
      continue;
    }
  }

  return knowledgeIds;
}

/**
 * Best-effort read of a domain's authorized reviewer group. Returns an
 * empty array (never throws) when the manifest is missing or fails to
 * parse, so a fresh repository root with no domain manifest yet can still
 * produce a proposal for human review -- {@link validatePromotionProposal}
 * is what turns an empty reviewer group into a hard rejection later.
 */
async function readDomainReviewers(
  repositoryRoot: string,
  domainId: string,
): Promise<readonly string[]> {
  try {
    const manifestPath = path.join(repositoryRoot, "domains", domainId, "domain.yaml");
    const manifest = domainManifestSchema.parse(parseYaml(await readFile(manifestPath, "utf8")));
    return manifest.reviewers;
  } catch {
    return [];
  }
}

/** Orders a page's validated frontmatter fields for stable, human-reviewable YAML output, grouping the source-reference-only fields (when present) with the rest of the schema's declared order. */
function orderedPageFrontmatter(page: PageFrontmatter): Record<string, unknown> {
  const ordered: Record<string, unknown> = {
    type: page.type,
    title: page.title,
    description: page.description,
    knowledge_id: page.knowledge_id,
    owner: page.owner,
    last_reviewed: page.last_reviewed,
  };
  if (page.resource !== undefined) {
    ordered.resource = page.resource;
  }
  if (page.type === "source-reference") {
    ordered.source_url = page.source_url;
    ordered.captured_on = page.captured_on;
    ordered.classification = page.classification;
  }
  ordered.tags = page.tags;
  ordered.related = page.related;
  ordered.sources = page.sources;
  ordered.aliases = page.aliases;
  if (page.superseded_by !== undefined) {
    ordered.superseded_by = page.superseded_by;
  }
  return ordered;
}

function serializeMarkdownPage(frontmatter: Record<string, unknown>, body: string): string {
  return `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n${body.trim()}\n`;
}

/** Writes `content` to `destinationPath` via a temp-file-then-rename (mirroring `conversion.ts`'s atomic-write pattern), then reopens and re-verifies it against what was actually written to disk before treating it as durable. */
async function writeAtomicallyAndVerify(destinationPath: string, content: string): Promise<void> {
  const directory = path.dirname(destinationPath);
  await mkdir(directory, { recursive: true });
  const tempPath = path.join(directory, `.${path.basename(destinationPath)}-${randomUUID()}.tmp`);

  await writeFile(tempPath, content, "utf8");
  await rename(tempPath, destinationPath);

  const reopened = await readFile(destinationPath, "utf8");
  if (reopened !== content) {
    throw new Error(
      `Reopened proposal file at ${destinationPath} does not match the content that was written`,
    );
  }
}

/**
 * Builds a fully reviewable promotion proposal for exactly one business
 * page and its one linked source reference, writing all of it beneath
 * `ingest/batches/<ingest-id>/promotion/proposed-pages/...` only -- *never*
 * beneath `domains/`. This function never merges, publishes, or otherwise
 * mutates governed catalog content: it produces a Git-diffable proposal
 * (page + source reference + a sibling review JSON carrying every piece of
 * evidence a human reviewer needs) that only becomes governed knowledge
 * once a human-reviewed pull request merges it. A caller with multiple
 * source references for one business page (or multiple business pages for
 * one ingest) is expected to call this once per (page, source reference)
 * pair; batch orchestration across many pages is intentionally out of
 * scope here.
 */
export async function buildPromotionProposal(
  input: PromotionProposalInput,
): Promise<PromotionProposalResult> {
  if (!INGEST_ID_RE.test(input.ingestId)) {
    throw new Error(`ingestId is not a recognized ingest identifier: ${input.ingestId}`);
  }
  if (!DOMAIN_ID_RE.test(input.domainId) || input.domainId.length > 64) {
    throw new Error(`domainId must be a lowercase slug: ${input.domainId}`);
  }
  if (!PROMOTABLE_SECTIONS.includes(input.section)) {
    throw new Error(`section must be one of ${PROMOTABLE_SECTIONS.join(", ")}: ${input.section}`);
  }

  const page = pageFrontmatterSchema.parse(input.page);
  if (page.type === "source-reference") {
    throw new Error("page must not be a source-reference; use sourceReference for evidence pages");
  }
  if (!allowedTypesBySection[input.section].includes(page.type)) {
    throw new Error(`page type "${page.type}" is not allowed in section "${input.section}"`);
  }

  const sourceReference = pageFrontmatterSchema.parse(input.sourceReference);
  if (sourceReference.type !== "source-reference") {
    throw new Error("sourceReference.type must be source-reference");
  }
  if (!sourceReference.source_url.startsWith("https://")) {
    throw new Error("sourceReference.source_url must be an HTTPS permalink");
  }
  if (!page.sources.includes(sourceReference.knowledge_id)) {
    throw new Error(
      `sourceReference.knowledge_id (${sourceReference.knowledge_id}) must be listed in page.sources`,
    );
  }

  if (input.evidence.sourceVersionIds.length === 0) {
    throw new Error("evidence.sourceVersionIds must include at least one accepted source version");
  }
  for (const sourceVersionId of input.evidence.sourceVersionIds) {
    if (!SOURCE_VERSION_ID_RE.test(sourceVersionId)) {
      throw new Error(
        `evidence.sourceVersionIds contains an unrecognized source version id: ${sourceVersionId}`,
      );
    }
  }

  const unsafeIssues = [
    ...scanUnsafeContent(input.body, "body"),
    ...scanUnsafeContent(page.title, "page.title"),
    ...scanUnsafeContent(page.description, "page.description"),
    ...scanUnsafeContent(sourceReference.title, "sourceReference.title"),
    ...scanUnsafeContent(sourceReference.description, "sourceReference.description"),
    ...input.evidence.warnings.flatMap((warning, index) =>
      scanUnsafeContent(warning, `evidence.warnings[${index}]`),
    ),
  ];
  if (unsafeIssues.length > 0) {
    throw new Error(
      `Refusing to write a promotion proposal containing unsafe content: ${unsafeIssues
        .map((issue) => issue.code)
        .join(", ")}`,
    );
  }

  const existingKnowledgeIds = await collectGovernedKnowledgeIds(input.repositoryRoot);
  if (existingKnowledgeIds.has(page.knowledge_id)) {
    throw new Error(
      `Knowledge ID collision with an already governed page: ${page.knowledge_id}`,
    );
  }
  if (existingKnowledgeIds.has(sourceReference.knowledge_id)) {
    throw new Error(
      `Knowledge ID collision with an already governed page: ${sourceReference.knowledge_id}`,
    );
  }

  const proposedPagesRoot = path.join(
    input.repositoryRoot,
    "ingest",
    "batches",
    idSuffix(input.ingestId),
    "promotion",
    "proposed-pages",
    "domains",
    input.domainId,
  );
  const sectionDir = path.join(proposedPagesRoot, input.section);
  const referencesDir = path.join(proposedPagesRoot, "references");

  const pageFileName = `${idSuffix(page.knowledge_id)}.md`;
  const referenceFileName = `${idSuffix(sourceReference.knowledge_id)}.md`;
  const reviewFileName = `${idSuffix(page.knowledge_id)}.review.json`;

  const proposedPath = path.join(sectionDir, pageFileName);
  const referencePath = path.join(referencesDir, referenceFileName);
  const reviewPath = path.join(sectionDir, reviewFileName);

  const ingestRoot = path.join(input.repositoryRoot, "ingest");
  assertWithinRoot(proposedPath, ingestRoot, "proposed page");
  assertWithinRoot(referencePath, ingestRoot, "source reference");
  assertWithinRoot(reviewPath, ingestRoot, "review document");

  await assertNoCaseInsensitiveCollision(sectionDir, pageFileName);
  await assertNoCaseInsensitiveCollision(sectionDir, reviewFileName);
  await assertNoCaseInsensitiveCollision(referencesDir, referenceFileName);

  const reviewerGroup = await readDomainReviewers(input.repositoryRoot, input.domainId);

  const reviewDocument: PromotionReviewDocument = {
    schema_version: "1.0",
    ingest_id: input.ingestId,
    domain_id: input.domainId,
    section: input.section,
    knowledge_id: page.knowledge_id,
    source_reference_knowledge_id: sourceReference.knowledge_id,
    source_version_ids: input.evidence.sourceVersionIds,
    duplicate_decisions: input.evidence.duplicateDecisions,
    provider_status: input.evidence.providerStatus,
    warnings: input.evidence.warnings,
    // `PromotionEvidence` carries no uncertainties field; this is always an
    // honest empty placeholder rather than invented data.
    uncertainties: [],
    owner: page.owner,
    reviewer_group: reviewerGroup,
    proposed_at: new Date().toISOString(),
  };

  const pageContent = serializeMarkdownPage(orderedPageFrontmatter(page), input.body);
  const referenceContent = serializeMarkdownPage(
    orderedPageFrontmatter(sourceReference),
    sourceReference.description,
  );
  const reviewContent = JSON.stringify(reviewDocument, null, 2);

  await writeAtomicallyAndVerify(proposedPath, pageContent);
  await writeAtomicallyAndVerify(referencePath, referenceContent);
  await writeAtomicallyAndVerify(reviewPath, reviewContent);

  return { proposedPath, referencePath, reviewPath };
}

/**
 * A pure, synchronous, non-throwing acceptance check over an
 * already-written {@link PromotionReviewDocument}. Never mutates anything
 * and never performs I/O -- it only inspects the review evidence a
 * proposal already carries and reports every reason a human reviewer
 * should reject it, rather than stopping at the first failure, so a
 * reviewer sees the complete list of outstanding blockers in one pass.
 */
export function validatePromotionProposal(review: PromotionReviewDocument): PromotionValidationResult {
  const issues: string[] = [];

  if (review.reviewer_group.length === 0) {
    issues.push("Proposal has no assigned domain reviewer group.");
  }
  if (review.source_version_ids.length === 0) {
    issues.push("Proposal has no supporting source-version evidence.");
  }
  for (const candidate of review.duplicate_decisions) {
    if (candidate.humanClassification === null) {
      issues.push(`Duplicate candidate ${candidate.sourceId} has not been reviewed by a human yet.`);
    }
  }
  if (review.provider_status !== "verified" && review.warnings.length === 0) {
    issues.push(
      `Provider status "${review.provider_status}" is not verified but carries no surfaced warnings.`,
    );
  }

  return { valid: issues.length === 0, issues };
}
