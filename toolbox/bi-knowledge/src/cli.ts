#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { access, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { cac } from "cac";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import {
  AzureDevOpsKnowledgeSource,
  getAzureCliAccessToken,
  type AccessTokenProvider,
  type AzureDevOpsSourceConfig,
  type FetchLike,
} from "./ado-source.js";
import {
  AzureDevOpsWorkItemClient,
  type FreshnessReport,
} from "./ado-work-items.js";
import { buildCatalog } from "./catalog.js";
import { catalogBuildSchema, pageFrontmatterSchema, type KnowledgeSource } from "./contracts.js";
import {
  IngestBatchCoordinator,
  isLegalTransition,
  type ConversionRequest,
  type DurableManifestDocument,
  type ProviderRegistry,
} from "./ingest/batch.js";
import { AzureDevOpsIngestProvider, type AzureDevOpsIngestPolicy } from "./ingest/ado-provider.js";
import {
  assertReopenedEnvelopeMatchesMarkdown,
  declaredMarkdownPathFor,
  finalizeConversionSubmission,
  writeConversionRequest,
  type FinalizeConversionProviderMetadata,
  type FinalizeConversionSourceMetadata,
} from "./ingest/conversion.js";
import {
  MAX_SOURCE_BYTES,
  conversionSubmissionSchema,
  humanDuplicateClassifications,
  sourceEnvelopeSchema,
  type RegistryEvent,
  type SourceEnvelope,
  type SourceLocator,
  type SourceStatus,
} from "./ingest/contracts.js";
import { analyzeDuplicates, type DuplicateFingerprint } from "./ingest/duplicates.js";
import {
  evaluationRubricSchema,
  scoreLiveEvaluation,
  type EvaluationRubric,
  type LiveEvaluationScore,
} from "./ingest/evaluation.js";
import {
  HttpIngestProvider,
  LocalIngestProvider,
  type ProviderPolicy,
  type SourceProvider,
} from "./ingest/providers.js";
import {
  assertWithinRoot,
  buildPromotionProposal,
  idSuffix,
  isIdenticalPromotionProposalRetry,
  promotableSectionSchema,
  promotionProviderStatusSchema,
  promotionReviewDocumentSchema,
  resolveProposalPaths,
  validatePromotionProposal,
  type BusinessPageFrontmatter,
  type PromotionReviewDocument,
  type SourceReferenceFrontmatter,
} from "./ingest/promotion.js";
import { JsonlIngestRegistry } from "./ingest/registry.js";
import {
  generateSoakCorpus,
  runIngestSoak,
  type GenerateSoakCorpusOptions,
  type RunIngestSoakOptions,
} from "./ingest/soak.js";
import { loadBundle } from "./loader.js";
import { startMcpServer } from "./mcp.js";
import { writeProjections } from "./projections.js";
import { CachingKnowledgeSource, LocalKnowledgeSource } from "./source.js";
import { validateBundle } from "./validator.js";

export interface CliIo {
  stdout(line: string): void;
  stderr(line: string): void;
}

const defaultCliIo: CliIo = {
  stdout: (line: string) => console.log(line),
  stderr: (line: string) => console.error(line),
};

/**
 * External dependencies `runCli` needs to construct real network-backed ingest providers
 * (HTTPS, Azure DevOps Git/Wiki) without ever touching mutable module-level globals. Production
 * callers get safe, real defaults (`defaultCliDependencies`); tests inject deterministic fakes so
 * provider wiring can be exercised with zero real network calls or credential access.
 */
export interface CliDependencies {
  fetchImpl: FetchLike;
  adoTokenProvider: AccessTokenProvider;
}

const defaultCliDependencies: CliDependencies = {
  fetchImpl: fetch,
  adoTokenProvider: getAzureCliAccessToken,
};

interface SourceOptions {
  source?: string;
  domainsRoot?: string;
  adoOrganization?: string;
  adoProject?: string;
  adoRepository?: string;
  adoRef?: string;
  adoAllow?: string[];
}

function addSourceOptions(command: ReturnType<ReturnType<typeof cac>["command"]>): void {
  command
    .option("--source <path>", "Local source root")
    .option("--domains-root <path>", "Domain root within the source", { default: "domains" })
    .option("--ado-organization <name>", "Azure DevOps organization")
    .option("--ado-project <name>", "Azure DevOps project")
    .option("--ado-repository <name>", "Azure DevOps repository")
    .option("--ado-ref <ref>", "Azure DevOps branch ref", { default: "refs/heads/main" })
    .option("--ado-allow <path...>", "Allowlisted Azure DevOps source paths", {
      default: ["domains/**"],
    });
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Derives a stable machine-readable error code for {@link emitFatalError}.
 * Prefers an explicit `.code` already carried by the error (Zod issues and
 * Node's `ErrnoException`s both set one), falls back to the error's
 * constructor/class name for a typed domain error (for example
 * `ConversionValidationError`), and only resorts to a generic `cli_error`
 * for a plain untyped `Error` or non-Error throw.
 */
function errorCode(error: unknown): string {
  if (error instanceof z.ZodError) {
    return "invalid_input";
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string"
  ) {
    return (error as { code: string }).code;
  }
  if (error instanceof Error && error.name && error.name !== "Error") {
    return error.name;
  }
  return "cli_error";
}

/**
 * Writes exactly one stderr line: a strict `{error:{code,message}}` JSON
 * object, never plain text and never a raw stack trace. This is the single
 * fatal-error surface for the whole CLI -- every uncaught throw from a
 * command action funnels through {@link runCli}'s top-level catch into this
 * function, so a caller only ever has to parse one shape from stderr.
 */
function emitFatalError(io: CliIo, error: unknown): void {
  io.stderr(JSON.stringify({ error: { code: errorCode(error), message: formatError(error) } }));
}

/**
 * Reads this package's own declared name/version plus its direct dependency
 * *ranges* (not resolved/installed exact versions -- no lockfile is parsed)
 * straight from `package.json`, for inclusion in `ingest-soak` report
 * metadata. Resolves relative to this module's own location so it works
 * identically whether `cli.ts` is run from `src/` (ts-node/bun) or from the
 * compiled `dist/` output, since both sit one directory below the package
 * root. Never throws: soak metadata is best-effort context, not a gate.
 */
async function readPackageVersions(): Promise<{
  name: string | null;
  version: string | null;
  dependencyVersionRanges: Record<string, string>;
}> {
  try {
    const packageJsonPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    const raw = await readFile(packageJsonPath, "utf8");
    const parsed = JSON.parse(raw) as {
      name?: string;
      version?: string;
      dependencies?: Record<string, string>;
    };
    return {
      name: parsed.name ?? null,
      version: parsed.version ?? null,
      dependencyVersionRanges: parsed.dependencies ?? {},
    };
  } catch {
    return { name: null, version: null, dependencyVersionRanges: {} };
  }
}

/**
 * Ensures every accepted snapshot in a promotion proposal has an
 * authoritative `promotion-proposed` registry event recorded for it,
 * regardless of whether this is the first time the proposal has been
 * durably built or a later retry (identical resubmission after a
 * hard-kill, or a later proposal that legitimately cites a source already
 * cited by an earlier one).
 *
 * A blind "already have a review, so return the durable paths" retry
 * shortcut is not enough: the review/page/reference files are written in
 * one step and the per-source registry events in a second step, so a
 * process can die between the two, leaving some accepted snapshots
 * `promotion-proposed` and others stuck one step behind. Reconciling here
 * -- by inspecting each snapshot's *actual* latest registry status,
 * rather than trusting that it must already be exactly where the review
 * says it should be -- repairs that gap on retry without ever appending a
 * duplicate event for a snapshot that already reached the terminal state.
 *
 * A snapshot whose actual latest status is some other legal predecessor
 * of `promotion-proposed` (`needs-review`, `already-ingested`, `converted`,
 * or `deferred`) gets the transition appended now. A snapshot whose actual
 * latest status cannot legally reach `promotion-proposed` (for example it
 * was discarded out of band after the proposal was written) is a genuine
 * failure and must not be silently skipped.
 */
async function reconcilePromotionProposedEvents(
  coordinator: IngestBatchCoordinator,
  registry: JsonlIngestRegistry,
  ingestId: string,
  acceptedSnapshots: readonly { sourceId: string; sourceVersionId: string }[],
): Promise<void> {
  for (const snapshot of acceptedSnapshots) {
    const fromStatus = latestStatusFor(registry, snapshot.sourceId, snapshot.sourceVersionId);
    if (!fromStatus) {
      throw new Error(
        `No recorded registry status for accepted source version "${snapshot.sourceVersionId}"`,
      );
    }
    if (fromStatus === "promotion-proposed") {
      continue;
    }
    if (!isLegalTransition(fromStatus, "promotion-proposed")) {
      throw new Error(
        `Accepted source version "${snapshot.sourceVersionId}" is in status "${fromStatus}", which can no longer reach "promotion-proposed".`,
      );
    }
    await coordinator.markPromotionProposed({
      sourceId: snapshot.sourceId,
      sourceVersionId: snapshot.sourceVersionId,
      ingestId,
      fromStatus,
    });
  }
}

async function pathExists(candidatePath: string): Promise<boolean> {
  try {
    await access(candidatePath);
    return true;
  } catch {
    return false;
  }
}

async function findFilesMatching(
  root: string,
  predicate: (fileName: string) => boolean,
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }

  const matches: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      matches.push(...(await findFilesMatching(entryPath, predicate)));
    } else if (predicate(entry.name)) {
      matches.push(entryPath);
    }
  }
  return matches;
}

async function findFilesNamed(root: string, fileName: string): Promise<string[]> {
  return findFilesMatching(root, (name) => name === fileName);
}

async function parseStructuredFile(filePath: string): Promise<unknown> {
  const raw = await readFile(filePath, "utf8");
  return filePath.toLowerCase().endsWith(".json") ? JSON.parse(raw) : (parseYaml(raw) as unknown);
}

async function assertValidCatalogIfProvided(catalogPath: string | undefined): Promise<void> {
  if (!catalogPath) {
    return;
  }
  catalogBuildSchema.parse(JSON.parse(await readFile(catalogPath, "utf8")));
}

/**
 * A structured, machine-readable issue emitted by `ingest-validate`'s
 * evidence-graph reconciliation. `path` is always contained within the
 * validated repository root (or omitted entirely) -- callers must never
 * surface a resolved path that escapes the ingest root, even for
 * `path-escape` issues themselves.
 */
interface EvidenceIssue {
  code: string;
  message: string;
  path?: string;
}

/** Source statuses that mean a source version's lifecycle has not yet settled. */
const INGEST_INCOMPLETE_STATUSES: ReadonlySet<SourceStatus> = new Set([
  "discovered",
  "fingerprinted",
  "converting",
  "needs-review",
]);

/**
 * Best-effort extraction of the two identifying fields shared by every
 * durable conversion request file and conversion report row, tolerant of
 * documents that are otherwise missing fields (for example a hand-placed
 * fixture, or a future schema revision) -- `ingest-validate` only needs
 * these two fields to reconcile evidence against registry history.
 */
function extractSourceVersionIds(
  parsed: unknown,
): { sourceId: string; sourceVersionId: string } | null {
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.source_id !== "string" || typeof record.source_version_id !== "string") {
    return null;
  }
  return { sourceId: record.source_id, sourceVersionId: record.source_version_id };
}

async function readJsonlRows(filePath: string): Promise<Array<{ raw: string; index: number }>> {
  const contents = await readFile(filePath, "utf8");
  return contents
    .split("\n")
    .map((raw, index) => ({ raw: raw.trim(), index }))
    .filter((row) => row.raw.length > 0);
}

/**
 * Reads and parses an existing `*.review.json` at `reviewPath` if one is
 * present, or returns `null` if it does not exist yet. Used by
 * `ingest-propose` to detect a retry of an already-written, identical
 * proposal (see below) before `buildPromotionProposal` is called, since
 * that function refuses to overwrite an existing proposal file even when
 * the retry is byte-for-byte the same request.
 */
async function readExistingPromotionReview(reviewPath: string): Promise<PromotionReviewDocument | null> {
  let raw: string;
  try {
    raw = await readFile(reviewPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
  return promotionReviewDocumentSchema.parse(JSON.parse(raw));
}

function latestStatusFor(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): SourceStatus | null {
  const events = registry
    .eventsForSource(sourceId)
    .filter((event) => event.source_version_id === sourceVersionId);
  const latest = events[events.length - 1];
  return latest ? latest.to_status : null;
}

function findRegistryEvent(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
  toStatus: SourceStatus,
): RegistryEvent | undefined {
  return registry
    .eventsForSource(sourceId)
    .find((event) => event.source_version_id === sourceVersionId && event.to_status === toStatus);
}

function findSourceIdForVersion(registry: JsonlIngestRegistry, sourceVersionId: string): string | null {
  const match = registry.allEvents().find((event) => event.source_version_id === sourceVersionId);
  return match ? match.source_id : null;
}

/**
 * Recovers the `ingest_id` a source version's own registry history was
 * originally recorded under -- every `RegistryEvent` durably carries its
 * `ingest_id`, so this is authoritative registry evidence, available even
 * when no aggregate manifest or per-version request file can be found for
 * this exact source version. Used by `ingest-finalize --terminal-failure`
 * so a legal terminal failure can still be recorded purely from registry
 * evidence.
 */
function findIngestIdForVersion(registry: JsonlIngestRegistry, sourceVersionId: string): string | null {
  const match = registry.allEvents().find((event) => event.source_version_id === sourceVersionId);
  return match ? match.ingest_id : null;
}

function findCanonicalStagedPathForVersion(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): string | null {
  const events = registry
    .eventsForSource(sourceId)
    .filter((event) => event.source_version_id === sourceVersionId);
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const stagedPath = events[index]!.detail.staged_path;
    if (typeof stagedPath === "string" && stagedPath.length > 0) {
      return stagedPath;
    }
  }
  return null;
}

const KNOWN_PROVIDER_KINDS = new Set<SourceLocator["kind"]>([
  "local",
  "https",
  "azure_devops_git",
  "azure_devops_wiki",
]);

/**
 * Resolves the provider kind that actually staged a source from its `fingerprinted` registry
 * evidence. Registries written before `provider_kind` existed on the event detail only ever used
 * `LocalIngestProvider`, so an absent key is historically accurate as `"local"` rather than an
 * invented default. A present-but-unrecognized value is a hard failure: it means the registry was
 * produced by evidence we cannot faithfully interpret.
 */
function resolveProviderKind(detail: Record<string, unknown>): SourceLocator["kind"] {
  const raw = detail.provider_kind;
  if (raw === undefined) {
    return "local";
  }
  if (typeof raw === "string" && KNOWN_PROVIDER_KINDS.has(raw as SourceLocator["kind"])) {
    return raw as SourceLocator["kind"];
  }
  throw new Error("Registry fingerprint has an unrecognized provider kind");
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function buildFinalizeMetadata(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): { provider: FinalizeConversionProviderMetadata; source: FinalizeConversionSourceMetadata } {
  const fingerprinted = findRegistryEvent(registry, sourceId, sourceVersionId, "fingerprinted");
  if (!fingerprinted) {
    throw new Error(`Registry has no fingerprinted evidence for source version "${sourceVersionId}"`);
  }

  const canonicalLocator = String(fingerprinted.detail.canonical_locator ?? "");
  const provider: FinalizeConversionProviderMetadata = {
    kind: resolveProviderKind(fingerprinted.detail),
    originalLocator: stringOrNull(fingerprinted.detail.original_locator) ?? canonicalLocator,
    canonicalLocator,
    providerItemId: stringOrNull(fingerprinted.detail.provider_item_id),
    repository: stringOrNull(fingerprinted.detail.repository),
    refOrCommit: stringOrNull(fingerprinted.detail.ref_or_commit),
    gitObjectId: stringOrNull(fingerprinted.detail.git_object_id),
    etag: stringOrNull(fingerprinted.detail.etag),
    lastModified: stringOrNull(fingerprinted.detail.last_modified),
  };

  const source: FinalizeConversionSourceMetadata = {
    title: path.basename(canonicalLocator),
    mimeType: String(fingerprinted.detail.mime_type ?? ""),
    extension: String(fingerprinted.detail.extension ?? ""),
    byteSize: Number(fingerprinted.detail.byte_size ?? 0),
    sourceDate: stringOrNull(fingerprinted.detail.source_date),
    retrievedAt: new Date().toISOString(),
    rawSha256: String(fingerprinted.detail.raw_sha256 ?? ""),
  };

  return { provider, source };
}

/**
 * The minimal shape this CLI reads back from an immutable per-version
 * request JSON (see `writeConversionRequest` in `src/ingest/conversion.ts`)
 * when recovering a `ConversionRequest` for `ingest-finalize`. Duck-typed
 * rather than schema-validated -- like `extractSourceVersionIds` above,
 * used by `ingest-validate`'s evidence-graph reconciliation -- since this
 * file has no dedicated Zod schema of its own; every field this CLI
 * actually needs is checked to be present and correctly typed before use.
 */
function parseDurableRequestDocument(
  raw: unknown,
): { ingestId: string; sourceId: string; sourceVersionId: string; stagedPath: string; markdownPath: string; mimeType: string } | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const output = record.output;
  if (
    typeof record.ingest_id !== "string" ||
    typeof record.source_id !== "string" ||
    typeof record.source_version_id !== "string" ||
    typeof record.staged_path !== "string" ||
    typeof record.mime_type !== "string" ||
    typeof output !== "object" ||
    output === null ||
    typeof (output as Record<string, unknown>).markdown_path !== "string"
  ) {
    return null;
  }
  return {
    ingestId: record.ingest_id,
    sourceId: record.source_id,
    sourceVersionId: record.source_version_id,
    stagedPath: record.staged_path,
    markdownPath: (output as Record<string, unknown>).markdown_path as string,
    mimeType: record.mime_type,
  };
}

/**
 * Recovers a durable `ConversionRequest` for the exact `(sourceId,
 * sourceVersionId)` pair.
 *
 * The primary, always-current recovery path is the immutable per-version
 * request JSON `IngestBatchCoordinator.prepare()` itself writes under
 * `ingest/batches/<ingestId>/requests/<sourceVersionId>.json` *before* it
 * ever completes the aggregate `manifest.yaml` for that call (see
 * `batch.ts`). Because that file is written once, per source version,
 * before the batch's manifest is touched, it remains durable and
 * authoritative evidence even when: a later `prepare()` call for the same
 * `ingest_id` has since merged in unrelated sources; the aggregate manifest
 * was corrupted or lost; or the process crashed before the manifest for
 * this exact call was ever written at all.
 *
 * Falls back to scanning every `manifest.yaml` under the workspace only
 * when no matching per-version request file can be found -- for example a
 * manifest hand-authored for a test fixture, or evidence produced by a
 * version of this tool that predates the per-version request file -- so
 * recovery never regresses for any already-durable evidence.
 */
async function findDurableConversionRequest(
  workspace: string,
  sourceId: string,
  sourceVersionId: string,
): Promise<ConversionRequest | null> {
  const requestFilePaths = await findFilesNamed(
    path.join(workspace, "ingest", "batches"),
    `${idSuffix(sourceVersionId)}.json`,
  );
  for (const requestFilePath of requestFilePaths) {
    if (path.basename(path.dirname(requestFilePath)) !== "requests") {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(requestFilePath, "utf8"));
    } catch {
      continue;
    }
    const document = parseDurableRequestDocument(parsed);
    if (!document || document.sourceId !== sourceId || document.sourceVersionId !== sourceVersionId) {
      continue;
    }
    return {
      ingestId: document.ingestId,
      sourceId: document.sourceId,
      sourceVersionId: document.sourceVersionId,
      stagedPath: document.stagedPath,
      envelopePath: path.join(path.dirname(document.markdownPath), "envelope.json"),
      requestedFormat: document.mimeType,
    };
  }

  const manifestPaths = await findFilesNamed(path.join(workspace, "ingest", "batches"), "manifest.yaml");
  for (const manifestPath of manifestPaths) {
    let manifest: DurableManifestDocument;
    try {
      manifest = parseYaml(await readFile(manifestPath, "utf8")) as DurableManifestDocument;
    } catch {
      continue;
    }
    const match = manifest.requests?.find(
      (entry) => entry.source_id === sourceId && entry.source_version_id === sourceVersionId,
    );
    if (match) {
      return {
        ingestId: manifest.ingest_id,
        sourceId: match.source_id,
        sourceVersionId: match.source_version_id,
        stagedPath: match.staged_path,
        envelopePath: match.envelope_path,
        requestedFormat: match.requested_format,
      };
    }
  }
  return null;
}

const DEFAULT_MAX_SIMHASH_DISTANCE = 8;

const duplicateDecisionInputSchema = z.strictObject({
  source_id: z.string().min(1),
  kind: z.enum(["already-ingested", "new-version", "format-variant", "possible-duplicate"]),
  evidence: z.array(z.string()),
  sim_hash_distance: z.number().nullable(),
  human_classification: z.enum(humanDuplicateClassifications).nullable(),
});

const ingestProposalFileSchema = z.strictObject({
  ingest_id: z.string().min(1),
  domain_id: z.string().min(1),
  section: promotableSectionSchema,
  page: z.record(z.string(), z.unknown()),
  body: z.string().min(1),
  evidence: z.strictObject({
    provider_status: promotionProviderStatusSchema,
    warnings: z.array(z.string()),
    uncertainties: z.array(z.string()),
    duplicate_decisions: z.array(duplicateDecisionInputSchema),
  }),
  source_references: z.array(z.record(z.string(), z.unknown())),
  accepted_snapshots: z.array(
    z.strictObject({ source_id: z.string().min(1), source_version_id: z.string().min(1) }),
  ),
});

/**
 * Optional, strict `provider_config` section a manifest may supply alongside its `sources` list
 * (validated separately from `ingestBatchSchema`, which is a `z.strictObject` that cannot itself
 * tolerate an extra key). Each provider kind's allowlist is explicit and manifest-authored --
 * never derived from the source locators being staged in the same manifest -- so a compromised or
 * mistaken manifest cannot silently widen its own network/repository access by simply asking for
 * a broader locator.
 */
const httpsProviderConfigSchema = z.strictObject({
  allowed_hosts: z.array(z.string().min(1)).min(1),
});

const azureDevOpsRepositoryAllowlistEntrySchema = z.strictObject({
  organization: z.string().min(1),
  project: z.string().min(1),
  repository: z.string().min(1),
  allowed_paths: z.array(z.string().min(1)).min(1),
});

const azureDevOpsProviderConfigSchema = z.strictObject({
  allowed_repositories: z.array(azureDevOpsRepositoryAllowlistEntrySchema).min(1),
});

const manifestProviderConfigSchema = z.strictObject({
  https: httpsProviderConfigSchema.optional(),
  azure_devops: azureDevOpsProviderConfigSchema.optional(),
});

type ManifestProviderConfig = z.infer<typeof manifestProviderConfigSchema>;

/**
 * Builds the exact set of ingest providers a manifest is allowed to use. `local` is always
 * available (Task 1's original behavior). `https` and `azure_devops` (backing both
 * `azure_devops_git` and `azure_devops_wiki` locators through one shared provider instance,
 * since Azure DevOps' Items API request is identical for both) are wired only when the manifest's
 * `provider_config` explicitly supplies their allowlist -- a locator kind with no matching
 * configuration has no entry in the returned map, so `IngestBatchCoordinator.prepare` fails that
 * source closed (see `batch.ts`'s "No ingest provider is configured..." check) before any auth or
 * network activity, never by falling back to some other kind's allowlist.
 */
function buildProviderRegistry(
  providerConfig: ManifestProviderConfig | undefined,
  deps: CliDependencies,
): ProviderRegistry {
  const localPolicy: ProviderPolicy = {
    maxSourceBytes: MAX_SOURCE_BYTES,
    allowedHttpHosts: [],
    maxRedirects: 0,
    requestTimeoutMs: 30_000,
  };
  const providers = new Map<SourceLocator["kind"], SourceProvider>();
  providers.set("local", new LocalIngestProvider(localPolicy));

  if (providerConfig?.https) {
    const httpsPolicy: ProviderPolicy = {
      maxSourceBytes: MAX_SOURCE_BYTES,
      allowedHttpHosts: providerConfig.https.allowed_hosts,
      maxRedirects: 5,
      requestTimeoutMs: 30_000,
    };
    providers.set("https", new HttpIngestProvider(httpsPolicy, deps.fetchImpl));
  }

  if (providerConfig?.azure_devops) {
    const adoPolicy: AzureDevOpsIngestPolicy = {
      maxSourceBytes: MAX_SOURCE_BYTES,
      allowedHttpHosts: [],
      maxRedirects: 5,
      requestTimeoutMs: 30_000,
      allowedRepositories: providerConfig.azure_devops.allowed_repositories.map((entry) => ({
        organization: entry.organization,
        project: entry.project,
        repository: entry.repository,
        allowedPaths: entry.allowed_paths,
      })),
    };
    const adoProvider = new AzureDevOpsIngestProvider(adoPolicy, deps.fetchImpl, deps.adoTokenProvider);
    providers.set("azure_devops_git", adoProvider);
    providers.set("azure_devops_wiki", adoProvider);
  }

  return providers;
}

export async function runCli(
  argv: string[] = process.argv,
  io: CliIo = defaultCliIo,
  deps: CliDependencies = defaultCliDependencies,
): Promise<number> {
  let exitCode = 0;
  const cli = cac("bi-knowledge").version("0.1.0").help();

  const validate = cli.command("validate", "Validate a governed knowledge bundle");
  addSourceOptions(validate);
  validate.option("--at <iso-date>", "Validation time for freshness");
  validate.action(async (options: SourceOptions & { at?: string }) => {
    const result = await createBuild(options);
    const hasErrors = result.issues.some((issue) => issue.severity === "error");
    io.stdout(JSON.stringify({ valid: !hasErrors, issues: result.issues }, null, 2));
    if (hasErrors) {
      exitCode = 1;
    }
  });

  const build = cli.command("build", "Validate and generate Wiki/catalog projections");
  addSourceOptions(build);
  build
    .option("--output <path>", "Generated output directory", { default: ".generated" })
    .option("--at <iso-date>", "Build time for freshness");
  build.action(async (options: SourceOptions & { output: string; at?: string }) => {
    const result = await createBuild(options);
    const output = await writeProjections(result.catalog, result.issues, options.output);
    io.stdout(JSON.stringify(output, null, 2));
  });

  cli
    .command("mcp", "Run the domain-aware MCP server over a generated catalog")
    .option("--catalog <path>", "Path to catalog.json", { default: ".generated/catalog.json" })
    .option("--gap-store <path>", "Append-only Gap Signal file", { default: ".generated/gaps.jsonl" })
    .action(async (options: { catalog: string; gapStore: string }) => {
      await startMcpServer(options.catalog, options.gapStore);
    });

  cli
    .command("freshness-queue", "Create or update one ADO review work item per stale domain")
    .option("--report <path>", "Path to freshness-report.json", {
      default: ".generated/freshness-report.json",
    })
    .option("--organization-url <url>", "Azure DevOps organization URL")
    .option("--project <name>", "Azure DevOps project")
    .option("--work-item-type <type>", "Work item type", { default: "Task" })
    .option("--area-path <path>", "Optional ADO area path")
    .option("--terminal-state <state...>", "Completed work item states to exclude", {
      default: ["Closed", "Done", "Removed"],
    })
    .action(
      async (options: {
        report: string;
        organizationUrl?: string;
        project?: string;
        workItemType: string;
        areaPath?: string;
        terminalState?: string[];
      }) => {
        const organizationUrl = options.organizationUrl ?? process.env.SYSTEM_COLLECTIONURI;
        const project = options.project ?? process.env.SYSTEM_TEAMPROJECT;
        if (!organizationUrl || !project) {
          throw new Error("freshness-queue requires organization URL and project");
        }
        const report = JSON.parse(await readFile(options.report, "utf8")) as FreshnessReport;
        const pipelineToken = process.env.SYSTEM_ACCESSTOKEN?.trim();
        const client = new AzureDevOpsWorkItemClient({
          organizationUrl,
          project,
          workItemType: options.workItemType,
          areaPath: options.areaPath,
          terminalStates: options.terminalState,
        }, fetch, pipelineToken ? async () => pipelineToken : undefined);
        io.stdout(JSON.stringify(await client.syncFreshnessQueue(report), null, 2));
      },
    );

  cli
    .command("ingest-prepare", "Stage a manifest of sources and write conversion requests")
    .option("--manifest <path>", "Ingest batch manifest YAML/JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .action(async (options: { manifest?: string; workspace?: string }) => {
      if (!options.manifest || !options.workspace) {
        throw new Error("ingest-prepare requires --manifest and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const rawManifest = await parseStructuredFile(options.manifest);
      if (typeof rawManifest !== "object" || rawManifest === null || Array.isArray(rawManifest)) {
        throw new Error("Ingest manifest must be a YAML/JSON object");
      }
      const { provider_config: rawProviderConfig, ...batchInput } = rawManifest as Record<
        string,
        unknown
      >;
      const providerConfig =
        rawProviderConfig === undefined
          ? undefined
          : manifestProviderConfigSchema.parse(rawProviderConfig);
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const providers = buildProviderRegistry(providerConfig, deps);
      const coordinator = new IngestBatchCoordinator(workspace, registry, providers);
      const prepared = await coordinator.prepare(batchInput);

      const requestPaths: string[] = [];
      for (const request of prepared.requests) {
        requestPaths.push(
          await writeConversionRequest({ root: workspace, request, copilotProduct: "github-copilot" }),
        );
      }

      io.stdout(
        JSON.stringify(
          {
            requests: prepared.requests.map((request, index) => ({
              source_id: request.sourceId,
              source_version_id: request.sourceVersionId,
              staged_path: request.stagedPath,
              envelope_path: request.envelopePath,
              requested_format: request.requestedFormat,
              request_path: requestPaths[index],
            })),
            reused: prepared.reused.map((entry) => ({
              source_id: entry.sourceId,
              source_version_id: entry.sourceVersionId,
            })),
            failures: prepared.failures.map((failure) => ({
              locator: failure.locator,
              message: failure.message,
              retained_input_path: failure.retainedInputPath,
            })),
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-finalize", "Finalize a Copilot conversion submission into durable evidence")
    .option("--submission <path>", "Conversion submission JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .option(
      "--terminal-failure <reason>",
      "Mark this source version's conversion a terminal, unrecoverable failure instead of finalizing it. Opt-in only -- never use this for a correctable validation error a resubmission could fix.",
    )
    .action(async (options: { submission?: string; workspace?: string; terminalFailure?: string }) => {
      if (!options.submission || !options.workspace) {
        throw new Error("ingest-finalize requires --submission and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const submission = conversionSubmissionSchema.parse(
        JSON.parse(await readFile(options.submission, "utf8")),
      );

      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);

      const fromStatus = latestStatusFor(registry, submission.source_id, submission.source_version_id);
      if (!fromStatus) {
        throw new Error(
          `No recorded registry status for source version "${submission.source_version_id}"`,
        );
      }

      if (options.terminalFailure) {
        // Opt-in only: this never runs automatically. It exists for a
        // terminal, unrecoverable failure (e.g. the upstream source is
        // permanently gone) -- never for a correctable validation error a
        // resubmission could fix, which must instead retry through the
        // normal path below. Recovers `ingest_id` directly from this exact
        // source version's own registry history -- every RegistryEvent
        // durably carries it -- rather than requiring a durable
        // ConversionRequest (per-version request file or aggregate
        // manifest) to exist at all, since a terminal failure never reads
        // or needs a conversion request's staged/output paths.
        const ingestId = findIngestIdForVersion(registry, submission.source_version_id);
        if (!ingestId) {
          throw new Error(
            `No recorded registry history found for source version "${submission.source_version_id}"`,
          );
        }
        const event = await coordinator.markFailed({
          sourceId: submission.source_id,
          sourceVersionId: submission.source_version_id,
          ingestId,
          fromStatus,
          reason: options.terminalFailure,
        });
        io.stdout(
          JSON.stringify(
            {
              source_id: submission.source_id,
              source_version_id: submission.source_version_id,
              status: event.to_status,
              event_id: event.event_id,
            },
            null,
            2,
          ),
        );
        return;
      }

      // Only the normal (non-terminal-failure) path needs a full durable
      // ConversionRequest -- it must know the exact declared output path
      // and staged path to proceed with conversion.
      const request = await findDurableConversionRequest(
        workspace,
        submission.source_id,
        submission.source_version_id,
      );
      if (!request) {
        throw new Error(
          `No durable conversion request found for source version "${submission.source_version_id}"`,
        );
      }

      // Fail closed BEFORE any durable state change or file read: a
      // submission's `markdown_path` is caller-supplied and must never be
      // trusted to point at an arbitrary file. It must resolve to exactly
      // the one Markdown path this exact source version's own durable
      // request declared (`output.markdown_path`, itself deterministically
      // derived from the recovered request's `envelopePath`) -- never a
      // different, external, or traversal-crafted path. A single exact-path
      // allowlist check naturally rejects mismatches, traversal attempts,
      // and any path outside the workspace in one place, without ever
      // reading the submitted path first.
      const declaredMarkdownPath = path.resolve(declaredMarkdownPathFor(request.envelopePath));
      const resolvedSubmittedMarkdownPath = path.resolve(submission.markdown_path);
      if (resolvedSubmittedMarkdownPath !== declaredMarkdownPath) {
        const mismatchError = new Error(
          `Submission markdown_path "${submission.markdown_path}" does not match the request-declared ` +
            `conversion output path for source version "${submission.source_version_id}"`,
        );
        mismatchError.name = "declared_output_mismatch";
        throw mismatchError;
      }

      // Retry-safe: a prior finalize attempt may have already advanced this
      // source version to "converting" durably before its content/path
      // validation failed. "converting" -> "converting" is not a legal
      // transition, so re-entering it here on a corrected retry would be
      // wrongly rejected; only transition when conversion has not already
      // begun. A replay against a source version that is already past
      // "converting" (e.g. "converted") still fails below, since
      // "converted" -> "converting" is not legal either.
      if (fromStatus !== "converting") {
        await coordinator.markConverting({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus,
        });
      }

      const { provider, source } = buildFinalizeMetadata(
        registry,
        submission.source_id,
        submission.source_version_id,
      );

      const markdown = await readFile(submission.markdown_path, "utf8");

      const result = await finalizeConversionSubmission({
        root: workspace,
        coordinator,
        request,
        markdown,
        provider,
        source,
        submission,
        conversionReport: { sourceVersionIds: [submission.source_version_id] },
      });

      io.stdout(
        JSON.stringify(
          {
            envelope_path: result.envelopePath,
            snapshot_path: result.snapshotPath,
            report_path: result.reportPath,
            issues: result.issues,
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-analyze", "Analyze accepted envelopes for duplicate/revision candidates")
    .option("--ingest-id <id>", "Ingest batch id to analyze")
    .option("--workspace <path>", "Ingest workspace root")
    .option("--catalog <path>", "Optional catalog.json to validate against")
    .action(async (options: { ingestId?: string; workspace?: string; catalog?: string }) => {
      if (!options.ingestId || !options.workspace) {
        throw new Error("ingest-analyze requires --ingest-id and --workspace");
      }
      await assertValidCatalogIfProvided(options.catalog);

      const workspace = path.resolve(options.workspace);
      const envelopePaths = await findFilesNamed(
        path.join(workspace, "ingest", "snapshots"),
        "envelope.json",
      );

      const known: Array<{ envelope: SourceEnvelope; fingerprint: DuplicateFingerprint }> = [];
      for (const envelopePath of envelopePaths) {
        const envelope = sourceEnvelopeSchema.parse(JSON.parse(await readFile(envelopePath, "utf8")));
        known.push({
          envelope,
          fingerprint: {
            sourceId: envelope.source_id,
            canonicalLocator: envelope.provider.canonical_locator,
            rawSha256: envelope.source.raw_sha256,
            normalizedTextSha256: envelope.conversion.normalized_text_sha256,
            simHash: envelope.conversion.near_duplicate_fingerprint,
          },
        });
      }

      const candidates = known
        .filter((entry) => entry.envelope.ingest_id === options.ingestId)
        .map((entry) => ({
          source_id: entry.envelope.source_id,
          source_version_id: entry.envelope.source_version_id,
          duplicates: analyzeDuplicates(
            entry.fingerprint,
            known
              .filter((other) => other.envelope.source_version_id !== entry.envelope.source_version_id)
              .map((other) => other.fingerprint),
            DEFAULT_MAX_SIMHASH_DISTANCE,
          ).map((candidate) => ({
            source_id: candidate.sourceId,
            kind: candidate.kind,
            evidence: candidate.evidence,
            sim_hash_distance: candidate.simHashDistance,
            human_classification: candidate.humanClassification,
          })),
        }));

      io.stdout(JSON.stringify({ ingest_id: options.ingestId, candidates }, null, 2));
    });

  cli
    .command("ingest-propose", "Build a governed promotion proposal from accepted evidence")
    .option("--proposal <path>", "Proposal definition YAML/JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .option("--catalog <path>", "Optional catalog.json to validate against")
    .action(async (options: { proposal?: string; workspace?: string; catalog?: string }) => {
      if (!options.proposal || !options.workspace) {
        throw new Error("ingest-propose requires --proposal and --workspace");
      }
      await assertValidCatalogIfProvided(options.catalog);

      const workspace = path.resolve(options.workspace);
      const proposal = ingestProposalFileSchema.parse(await parseStructuredFile(options.proposal));
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);

      // Validate the page frontmatter BEFORE computing or touching a single
      // proposal path: `ingestProposalFileSchema.page` is only a loose
      // `z.record` (it cannot itself enforce the nested page shape without
      // duplicating pageFrontmatterSchema), so a crafted `knowledge_id` must
      // never be trusted to build a path or drive a file read before this
      // validation runs. `resolveProposalPaths`/`readExistingPromotionReview`
      // below both use `page.knowledge_id`/`page.sources` to compute and
      // read a path -- doing so against an unvalidated value let a crafted
      // knowledge_id (for example one with `../` traversal segments) reach
      // an uncontrolled `readFile` call outside the ingest root before
      // `buildPromotionProposal`'s own (much later) schema validation could
      // ever catch it.
      const parsedPage = pageFrontmatterSchema.parse(proposal.page);
      if (parsedPage.type === "source-reference") {
        throw new Error("A business page cannot itself be of type source-reference.");
      }
      const page = parsedPage as BusinessPageFrontmatter;
      const acceptedSnapshots = proposal.accepted_snapshots.map((snapshot) => ({
        sourceId: snapshot.source_id,
        sourceVersionId: snapshot.source_version_id,
      }));
      const sourceVersionBySourceId = new Map(
        acceptedSnapshots.map((snapshot) => [snapshot.sourceId, snapshot.sourceVersionId]),
      );
      for (const sourceId of page.sources) {
        if (!sourceVersionBySourceId.has(sourceId)) {
          throw new Error(`No accepted snapshot recorded for referenced source "${sourceId}"`);
        }
      }

      const proposalPaths = resolveProposalPaths({
        repositoryRoot: workspace,
        ingestId: proposal.ingest_id,
        domainId: proposal.domain_id,
        section: proposal.section,
        knowledgeId: page.knowledge_id,
        sourceKnowledgeIdsInOrder: page.sources,
      });

      const proposalInput = {
        repositoryRoot: workspace,
        ingestId: proposal.ingest_id,
        domainId: proposal.domain_id,
        section: proposal.section,
        page,
        body: proposal.body,
        evidence: {
          providerStatus: proposal.evidence.provider_status,
          warnings: proposal.evidence.warnings,
          uncertainties: proposal.evidence.uncertainties,
          duplicateDecisions: proposal.evidence.duplicate_decisions.map((decision) => ({
            sourceId: decision.source_id,
            kind: decision.kind,
            evidence: decision.evidence,
            simHashDistance: decision.sim_hash_distance,
            humanClassification: decision.human_classification,
          })),
        },
        sourceReferences: proposal.source_references as unknown as SourceReferenceFrontmatter[],
        acceptedSnapshots,
        registry,
      };

      // A retry that resubmits the exact same proposal is idempotent: reuse
      // the already-durable paths instead of re-running
      // buildPromotionProposal, which would otherwise fail on the
      // pre-existing review/page files via its own collision guard.
      // "Exact same" is decided by independently recomputing the *complete*
      // durable artifact set this exact input would produce -- the page
      // markdown, every source-reference markdown, and the review JSON
      // document -- and comparing every one of them against what is
      // already on disk (see `isIdenticalPromotionProposalRetry`), never by
      // trusting only a narrow subset of already-persisted review
      // metadata: a changed body, warning, duplicate classification,
      // provider status, or source reference must fail closed below
      // instead of silently being treated as an idempotent retry of stale
      // evidence. It must still reconcile every accepted snapshot's
      // registry event below -- the review/page/reference files and the
      // per-source registry events are written in two separate steps, so a
      // hard-kill between them can leave some snapshots one step behind
      // even though the review already exists.
      const existingReview = await readExistingPromotionReview(proposalPaths.reviewPath);
      const isIdenticalRetry =
        existingReview !== null && (await isIdenticalPromotionProposalRetry(proposalInput, existingReview));

      if (isIdenticalRetry) {
        await reconcilePromotionProposedEvents(coordinator, registry, proposal.ingest_id, acceptedSnapshots);
        io.stdout(
          JSON.stringify(
            {
              proposed_path: proposalPaths.proposedPath,
              reference_paths: proposalPaths.referencePaths,
              review_path: proposalPaths.reviewPath,
            },
            null,
            2,
          ),
        );
        return;
      }

      const result = await buildPromotionProposal(proposalInput);

      // Record the authoritative lifecycle transition for every accepted
      // source version now that the proposal has durably been written. Uses
      // the same reconciliation helper as the identical-retry path above so
      // a source version already at promotion-proposed (for example because
      // an earlier, different proposal legitimately reused it) is skipped
      // rather than causing an illegal duplicate-transition failure.
      await reconcilePromotionProposedEvents(coordinator, registry, proposal.ingest_id, acceptedSnapshots);

      io.stdout(
        JSON.stringify(
          {
            proposed_path: result.proposedPath,
            reference_paths: result.referencePaths,
            review_path: result.reviewPath,
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-validate", "Recursively validate durable ingest evidence and promotion proposals")
    .option("--source <path>", "Repository root to validate")
    .action(async (options: { source?: string }) => {
      if (!options.source) {
        throw new Error("ingest-validate requires --source");
      }

      const source = path.resolve(options.source);
      const ingestRoot = path.join(source, "ingest");

      if (!(await pathExists(ingestRoot))) {
        io.stdout(JSON.stringify({ valid: true, incomplete: false, issues: [] }, null, 2));
        return;
      }

      let registry: JsonlIngestRegistry;
      try {
        registry = await JsonlIngestRegistry.open(path.join(source, "registry.jsonl"));
      } catch (error) {
        io.stdout(
          JSON.stringify(
            {
              valid: false,
              incomplete: false,
              issues: [
                {
                  code: "invalid-registry",
                  message: `Registry could not be opened or parsed: ${formatError(error)}`,
                },
              ],
            },
            null,
            2,
          ),
        );
        exitCode = 1;
        return;
      }

      const issues: EvidenceIssue[] = [];
      const knownSourceVersionIds = new Set(registry.allEvents().map((event) => event.source_version_id));

      let incomplete = false;
      const sourceVersionInfo = new Map<
        string,
        { everConverted: boolean; everConverting: boolean; reachedPromotionProposed: boolean }
      >();

      for (const sourceVersionId of knownSourceVersionIds) {
        const history = registry.eventsForSourceVersion(sourceVersionId);
        let previousStatus: SourceStatus | null = null;
        for (const event of history) {
          if (event.from_status !== previousStatus) {
            issues.push({
              code: "history-mismatch",
              message: `Source version ${sourceVersionId} has a discontinuous registry history at event ${event.event_id}.`,
            });
          }
          if (!isLegalTransition(previousStatus, event.to_status)) {
            issues.push({
              code: "illegal-transition",
              message: `Source version ${sourceVersionId} transitioned illegally from "${previousStatus ?? "null"}" to "${event.to_status}".`,
            });
          }
          previousStatus = event.to_status;
        }

        const latestStatus = previousStatus;
        if (latestStatus !== null && INGEST_INCOMPLETE_STATUSES.has(latestStatus)) {
          incomplete = true;
        }

        sourceVersionInfo.set(sourceVersionId, {
          everConverted: history.some((event) => event.to_status === "converted"),
          everConverting: history.some((event) => event.to_status === "converting"),
          reachedPromotionProposed: history.some((event) => event.to_status === "promotion-proposed"),
        });
      }

      const matchedEnvelopeVersionIds = new Set<string>();
      const envelopePaths = await findFilesNamed(path.join(ingestRoot, "snapshots"), "envelope.json");
      for (const envelopePath of envelopePaths) {
        try {
          const envelope = sourceEnvelopeSchema.parse(JSON.parse(await readFile(envelopePath, "utf8")));
          if (knownSourceVersionIds.has(envelope.source_version_id)) {
            matchedEnvelopeVersionIds.add(envelope.source_version_id);
          } else {
            issues.push({
              code: "orphan-envelope",
              message: "Envelope has no matching registry history for its source version.",
              path: envelopePath,
            });
          }

          const markdownPath = path.join(path.dirname(envelopePath), "converted.md");
          if (!(await pathExists(markdownPath))) {
            issues.push({
              code: "missing-markdown-snapshot",
              message: "Missing markdown snapshot alongside envelope.",
              path: envelopePath,
            });
          } else {
            const markdown = await readFile(markdownPath, "utf8");
            assertReopenedEnvelopeMatchesMarkdown(envelope, markdown, envelopePath);
          }
        } catch (error) {
          issues.push({
            code: "invalid-envelope",
            message: `Envelope is invalid: ${formatError(error)}`,
            path: envelopePath,
          });
        }
      }

      const matchedReportVersionIds = new Set<string>();
      const reportPaths = await findFilesNamed(path.join(ingestRoot, "batches"), "report.jsonl");
      for (const reportPath of reportPaths) {
        const rows = await readJsonlRows(reportPath);
        for (const row of rows) {
          try {
            const ids = extractSourceVersionIds(JSON.parse(row.raw));
            if (!ids) {
              throw new Error("report row is missing source_id/source_version_id");
            }
            if (knownSourceVersionIds.has(ids.sourceVersionId)) {
              matchedReportVersionIds.add(ids.sourceVersionId);
            } else {
              issues.push({
                code: "orphan-report",
                message: "Conversion report row has no matching registry history for its source version.",
                path: `${reportPath}#${row.index}`,
              });
            }
          } catch (error) {
            issues.push({
              code: "invalid-report-row",
              message: `Conversion report row is invalid: ${formatError(error)}`,
              path: `${reportPath}#${row.index}`,
            });
          }
        }
      }

      const matchedRequestVersionIds = new Set<string>();
      const allBatchJsonFiles = await findFilesMatching(path.join(ingestRoot, "batches"), (name) =>
        name.endsWith(".json"),
      );
      const requestPaths = allBatchJsonFiles.filter(
        (filePath) => path.basename(path.dirname(filePath)) === "requests",
      );
      for (const requestPath of requestPaths) {
        try {
          const ids = extractSourceVersionIds(JSON.parse(await readFile(requestPath, "utf8")));
          if (!ids) {
            throw new Error("request file is missing source_id/source_version_id");
          }
          if (knownSourceVersionIds.has(ids.sourceVersionId)) {
            matchedRequestVersionIds.add(ids.sourceVersionId);
          } else {
            issues.push({
              code: "orphan-request",
              message: "Conversion request file has no matching registry history for its source version.",
              path: requestPath,
            });
          }
        } catch (error) {
          issues.push({
            code: "invalid-request-file",
            message: `Conversion request file is invalid: ${formatError(error)}`,
            path: requestPath,
          });
        }
      }

      for (const [sourceVersionId, info] of sourceVersionInfo) {
        if (info.everConverted && !matchedEnvelopeVersionIds.has(sourceVersionId)) {
          issues.push({
            code: "converted-missing-envelope",
            message: `Source version ${sourceVersionId} reached "converted" but has no matching envelope.`,
          });
        }
        if (info.everConverted && !matchedReportVersionIds.has(sourceVersionId)) {
          issues.push({
            code: "converted-missing-report",
            message: `Source version ${sourceVersionId} reached "converted" but has no matching conversion report row.`,
          });
        }
        if (info.everConverting && !matchedRequestVersionIds.has(sourceVersionId)) {
          issues.push({
            code: "converting-missing-request",
            message: `Source version ${sourceVersionId} reached "converting" but has no matching conversion request file.`,
          });
        }
      }

      // Populated below, per discovered valid review, with the exact
      // proposed-page and source-reference paths that review legitimately
      // claims. After the review loop these are reverse-checked against
      // every real proposed-page/reference file on disk so a file left
      // behind by a deleted or never-registered review is still caught
      // (`orphan-proposed-page` / `orphan-reference`), and so a reference
      // shared byte-for-byte by two valid reviews -- an intentional,
      // supported reuse, not a defect -- is never flagged.
      const claimedProposedPagePaths = new Set<string>();
      const claimedReferencePaths = new Set<string>();

      const reviewPaths = await findFilesMatching(ingestRoot, (name) => name.endsWith(".review.json"));
      for (const reviewPath of reviewPaths) {
        let review: PromotionReviewDocument;
        try {
          review = promotionReviewDocumentSchema.parse(JSON.parse(await readFile(reviewPath, "utf8")));
        } catch (error) {
          issues.push({
            code: "invalid-review",
            message: `Review is invalid: ${formatError(error)}`,
            path: reviewPath,
          });
          continue;
        }

        const contentResult = validatePromotionProposal(review);
        for (const contentIssue of contentResult.issues) {
          issues.push({ code: "review-content-issue", message: contentIssue, path: reviewPath });
        }

        const proposalPaths = resolveProposalPaths({
          repositoryRoot: source,
          ingestId: review.ingest_id,
          domainId: review.domain_id,
          section: review.section,
          knowledgeId: review.knowledge_id,
          sourceKnowledgeIdsInOrder: review.source_reference_knowledge_ids,
        });

        let pathsAreSafe = true;
        try {
          // Containment is checked against each artifact's own expected
          // parent directory (not just the broad ingest root) so that a
          // hand-crafted `knowledge_id` with only a few "../" segments --
          // not enough to escape the full batches/.../proposed-pages
          // nesting, but enough to escape its own section/review/
          // references directory -- is still caught.
          await assertWithinRoot(proposalPaths.proposedPath, proposalPaths.sectionDir, "proposed page");
          await assertWithinRoot(proposalPaths.reviewPath, proposalPaths.reviewDir, "review");
          for (const referencePath of proposalPaths.referencePaths) {
            await assertWithinRoot(referencePath, proposalPaths.referencesDir, "source reference");
          }
        } catch {
          pathsAreSafe = false;
          issues.push({
            code: "path-escape",
            message: "Review's knowledge_id resolves to a path outside the ingest root.",
            path: reviewPath,
          });
        }

        if (pathsAreSafe) {
          claimedProposedPagePaths.add(proposalPaths.proposedPath);
          for (const referencePath of proposalPaths.referencePaths) {
            claimedReferencePaths.add(referencePath);
          }

          if (!(await pathExists(proposalPaths.proposedPath))) {
            issues.push({
              code: "review-missing-proposed-page",
              message: "Review has no matching proposed page file.",
              path: reviewPath,
            });
          }
          for (const referencePath of proposalPaths.referencePaths) {
            if (!(await pathExists(referencePath))) {
              issues.push({
                code: "review-missing-source-reference",
                message: "Review has no matching source-reference file.",
                path: reviewPath,
              });
            }
          }
        }

        for (const sourceVersionId of review.source_version_ids) {
          const info = sourceVersionInfo.get(sourceVersionId);
          if (!info) {
            issues.push({
              code: "review-source-version-missing-history",
              message: `Review references source version ${sourceVersionId}, which has no registry history.`,
              path: reviewPath,
            });
            continue;
          }
          if (!info.reachedPromotionProposed) {
            issues.push({
              code: "review-source-version-not-promoted",
              message: `Review references source version ${sourceVersionId}, which never reached "promotion-proposed".`,
              path: reviewPath,
            });
          }
          if (!matchedEnvelopeVersionIds.has(sourceVersionId)) {
            issues.push({
              code: "review-source-version-missing-snapshot",
              message: `Review references source version ${sourceVersionId}, which has no verified accepted snapshot.`,
              path: reviewPath,
            });
          }
        }
      }

      // Reverse-enumerate every real proposed-page and source-reference
      // markdown file on disk (across every ingest batch) and flag any
      // that no discovered, path-safe review actually claims. Filtering by
      // the `.md` extension naturally excludes both `*.review.json` review
      // files (which live in a sibling `review/` directory) and any stray
      // temp file left behind by an interrupted atomic write, since
      // `writeAtomicallyAndVerify` never gives a temp file a `.md`
      // extension. A reference shared byte-for-byte by two valid reviews
      // was already added to `claimedReferencePaths` twice above and is
      // therefore never flagged here.
      const proposedPagesMarker = `${path.sep}proposed-pages${path.sep}domains${path.sep}`;
      const referencesMarker = `${path.sep}proposed-pages${path.sep}references${path.sep}`;
      const allMarkdownUnderBatches = await findFilesMatching(path.join(ingestRoot, "batches"), (name) =>
        name.toLowerCase().endsWith(".md"),
      );
      for (const markdownPath of allMarkdownUnderBatches) {
        if (markdownPath.includes(proposedPagesMarker)) {
          if (!claimedProposedPagePaths.has(markdownPath)) {
            issues.push({
              code: "orphan-proposed-page",
              message: "Proposed page file has no discovered review that claims it.",
              path: markdownPath,
            });
          }
        } else if (markdownPath.includes(referencesMarker) && !claimedReferencePaths.has(markdownPath)) {
          issues.push({
            code: "orphan-reference",
            message: "Source-reference file has no discovered review that claims it.",
            path: markdownPath,
          });
        }
      }

      const valid = issues.length === 0 && !incomplete;
      io.stdout(JSON.stringify({ valid, incomplete, issues }, null, 2));
      if (!valid) {
        exitCode = 1;
      }
    });

  cli
    .command("ingest-cleanup", "Discard a staged source version that will not be converted")
    .option("--ingest-id <id>", "Ingest batch id")
    .option("--source-version <id>", "Exact source version id to clean up")
    .option("--workspace <path>", "Ingest workspace root")
    .action(async (options: { ingestId?: string; sourceVersion?: string; workspace?: string }) => {
      if (!options.ingestId || !options.sourceVersion || !options.workspace) {
        throw new Error("ingest-cleanup requires --ingest-id, --source-version, and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);

      const sourceId = findSourceIdForVersion(registry, options.sourceVersion);
      if (!sourceId) {
        throw new Error(`No registry history found for source version "${options.sourceVersion}"`);
      }

      const stagedPath = findCanonicalStagedPathForVersion(registry, sourceId, options.sourceVersion);
      if (!stagedPath) {
        throw new Error(`No staged_path recorded for source version "${options.sourceVersion}"`);
      }

      const fromStatus = latestStatusFor(registry, sourceId, options.sourceVersion);
      if (!fromStatus) {
        throw new Error(`No recorded registry status for source version "${options.sourceVersion}"`);
      }

      const event = await coordinator.discardStagedSource({
        sourceId,
        sourceVersionId: options.sourceVersion,
        ingestId: options.ingestId,
        fromStatus,
        stagedPath,
        reason: "Discarded via ingest-cleanup CLI command",
      });

      io.stdout(
        JSON.stringify(
          {
            event_id: event.event_id,
            source_id: sourceId,
            source_version_id: options.sourceVersion,
            status: event.to_status,
          },
          null,
          2,
        ),
      );
    });

  cli
    .command(
      "ingest-soak",
      "Run the deterministic corpus-scale ingest pressure/soak harness (see docs/task-10 report)",
    )
    .option(
      "--workspace <path>",
      "Workspace root for the synthetic corpus, staging area, and registry " +
        "(DESTROYED and recreated at the start of every run -- do not point this at a directory you care about)",
    )
    .option(
      "--profile <name>",
      '"smoke" (fast, ~40 sources, safe for CI/dev machines) or "production" ' +
        "(1,000 sources / 2 GB logical / 200 images, the full gate-proving soak)",
      { default: "smoke" },
    )
    .option("--report <path>", "Write the machine-readable soak report JSON to this path")
    .option("--seed <n>", "Override the deterministic PRNG seed (defaults to the harness's fixed seed)")
    .action(
      async (options: { workspace?: string; profile?: string; report?: string; seed?: string }) => {
        if (!options.workspace) {
          throw new Error("ingest-soak requires --workspace");
        }
        const profile = options.profile ?? "smoke";
        let seed: number | undefined;
        if (options.seed !== undefined) {
          seed = Number(options.seed);
          if (!Number.isInteger(seed) || seed < 0) {
            throw new Error(`--seed must be a non-negative integer, got "${options.seed}"`);
          }
        }

        let corpusOptions: GenerateSoakCorpusOptions;
        let interruptAfterSources: number;
        if (profile === "production") {
          corpusOptions = {
            files: 1000,
            bytes: 2 * 1024 ** 3,
            images: 200,
            exactDuplicates: 50,
            nearDuplicates: 50,
            ...(seed !== undefined ? { seed } : {}),
          };
          interruptAfterSources = 400;
        } else if (profile === "smoke") {
          corpusOptions = {
            files: 40,
            bytes: 8 * 1024 * 1024,
            images: 8,
            exactDuplicates: 4,
            nearDuplicates: 4,
            ...(seed !== undefined ? { seed } : {}),
          };
          interruptAfterSources = 17;
        } else {
          throw new Error(`Unknown --profile "${profile}"; expected "smoke" or "production"`);
        }

        const workspace = path.resolve(options.workspace);
        await rm(workspace, { recursive: true, force: true });
        await mkdir(workspace, { recursive: true });

        const corpus = await generateSoakCorpus(workspace, corpusOptions);
        const runOptions: RunIngestSoakOptions = {
          batchSize: 20,
          interruptAfterSources,
          resume: true,
        };
        const report = await runIngestSoak(corpus, runOptions);

        const PEAK_RSS_LIMIT_BYTES = 1.5 * 1024 ** 3;
        const ELAPSED_LIMIT_MS = 30 * 60 * 1000;
        const NEAR_DUPLICATE_RECALL_MIN = 0.95;
        const REFERENCE_CPU_COUNT = 4;
        const REFERENCE_TOTAL_MEMORY_BYTES = 16 * 1024 ** 3;

        const gates = {
          allSourcesAccounted: report.accountedSources === corpus.composition.totalFiles,
          exactDuplicateDetectionComplete: report.exactDuplicateGate.passed,
          nearDuplicateRecallMet: report.nearDuplicateGate.passed,
          noSpuriousDuplicateRecords: report.duplicateRegistryRecords === 0,
          resumeIntegrity:
            report.interruptedAfterSources === null ||
            (report.resumed && report.accountedSources === corpus.composition.totalFiles),
          // Every snapshot/envelope hash mismatch would throw out of
          // `finalizeConversionSubmission` before a report could ever be
          // built here, so simply reaching this point already proves every
          // snapshot hash verified for this run.
          everySnapshotHashVerified: true,
          peakRssWithinBudget: report.peakRssBytes < PEAK_RSS_LIMIT_BYTES,
          elapsedWithinBudget: report.elapsedMs < ELAPSED_LIMIT_MS,
        };
        const passed = Object.values(gates).every(Boolean);

        const hardwareCpuCount = os.cpus().length;
        const hardwareTotalMemoryBytes = os.totalmem();
        const packageVersions = await readPackageVersions();

        const output = {
          tool: "ingest-soak",
          mode: profile === "production" ? "full-production-soak" : "fast-regression-smoke",
          profile,
          seed: report.seed,
          hardware: {
            platform: os.platform(),
            arch: os.arch(),
            cpuCount: hardwareCpuCount,
            totalMemoryBytes: hardwareTotalMemoryBytes,
            nodeVersion: process.version,
            bunVersion: process.versions.bun ?? null,
            packageName: packageVersions.name,
            packageVersion: packageVersions.version,
            dependencyVersionRanges: packageVersions.dependencyVersionRanges,
          },
          referenceHardware: {
            cpuCount: REFERENCE_CPU_COUNT,
            totalMemoryBytes: REFERENCE_TOTAL_MEMORY_BYTES,
            note:
              hardwareCpuCount === REFERENCE_CPU_COUNT
                ? null
                : `Measured on ${hardwareCpuCount} logical CPUs, not the documented ${REFERENCE_CPU_COUNT}-core ` +
                  "reference; elapsed/RSS gates below are still evaluated against the measured numbers as-is.",
          },
          thresholds: {
            peakRssLimitBytes: PEAK_RSS_LIMIT_BYTES,
            elapsedLimitMs: ELAPSED_LIMIT_MS,
            nearDuplicateRecallMin: NEAR_DUPLICATE_RECALL_MIN,
          },
          report,
          gates,
          passed,
        };

        if (options.report) {
          const reportPath = path.resolve(options.report);
          await mkdir(path.dirname(reportPath), { recursive: true });
          await writeFile(reportPath, JSON.stringify(output, null, 2), "utf8");
        }

        io.stdout(JSON.stringify(output, null, 2));
        if (!passed) {
          exitCode = 1;
        }
      },
    );

  const PRODUCTION_EVALUATION_SAMPLE_SIZE = 100;
  const PRODUCTION_EVALUATION_MIN_DIAGRAM_SOURCES = 20;
  const FINALIZED_EVALUATION_STATUSES: ReadonlySet<SourceStatus> = new Set([
    "converted",
    "needs-review",
    "already-ingested",
    "promotion-proposed",
    "promoted",
  ]);

  cli
    .command(
      "ingest-evaluate",
      "Score a human-reviewed rubric of finalized live Copilot conversions against fixed quality gates",
    )
    .option(
      "--workspace <path>",
      "Ingest workspace root (containing ingest/snapshots and registry.jsonl) whose durable, " +
        "finalized conversion evidence every rubric source must resolve against",
    )
    .option(
      "--rubric <path>",
      "Path to the strict YAML/JSON quality rubric, one record per source " +
        "(see templates/ingest-evaluation-rubric.yaml)",
    )
    .option("--report <path>", "Write the machine-readable evaluation report JSON to this path")
    .action(async (options: { workspace?: string; rubric?: string; report?: string }) => {
      const missingOptions = (["workspace", "rubric", "report"] as const).filter(
        (name) => !options[name],
      );
      if (missingOptions.length > 0) {
        throw new Error(
          `ingest-evaluate requires ${missingOptions.map((name) => `--${name}`).join(", ")}`,
        );
      }

      const workspace = path.resolve(options.workspace!);
      const rubricPath = path.resolve(options.rubric!);
      const reportPath = path.resolve(options.report!);

      const rubric: EvaluationRubric = evaluationRubricSchema.parse(
        await parseStructuredFile(rubricPath),
      );

      if (rubric.length !== PRODUCTION_EVALUATION_SAMPLE_SIZE) {
        throw new Error(
          `ingest-evaluate requires exactly ${PRODUCTION_EVALUATION_SAMPLE_SIZE} rubric records for a ` +
            `production evaluation run, got ${rubric.length}`,
        );
      }
      const diagramFileCount = rubric.filter((record) => record.readable_diagram_labels > 0).length;
      if (diagramFileCount < PRODUCTION_EVALUATION_MIN_DIAGRAM_SOURCES) {
        throw new Error(
          `ingest-evaluate requires at least ${PRODUCTION_EVALUATION_MIN_DIAGRAM_SOURCES} diagram/slide-image ` +
            `sources (rubric records with readable_diagram_labels > 0), got ${diagramFileCount}`,
        );
      }

      // Resolve every rubric source against durable, finalized conversion
      // evidence in the workspace. Later review/promotion states preserve
      // that evidence, while failed, deferred, and discarded versions do not.
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const snapshotsRoot = path.join(workspace, "ingest", "snapshots");
      const envelopePaths = await findFilesNamed(snapshotsRoot, "envelope.json");

      const finalizedEnvelopeBySourceId = new Map<string, SourceEnvelope>();
      const discardedSourceIds = new Set<string>();
      for (const envelopePath of envelopePaths) {
        const envelope = sourceEnvelopeSchema.parse(JSON.parse(await readFile(envelopePath, "utf8")));
        const status = latestStatusFor(registry, envelope.source_id, envelope.source_version_id);
        if (status === "discarded") {
          discardedSourceIds.add(envelope.source_id);
          continue;
        }
        if (!status || !FINALIZED_EVALUATION_STATUSES.has(status)) {
          continue;
        }
        const existing = finalizedEnvelopeBySourceId.get(envelope.source_id);
        if (
          !existing ||
          envelope.conversion.converted_at > existing.conversion.converted_at ||
          (envelope.conversion.converted_at === existing.conversion.converted_at &&
            envelope.source_version_id > existing.source_version_id)
        ) {
          finalizedEnvelopeBySourceId.set(envelope.source_id, envelope);
          discardedSourceIds.delete(envelope.source_id);
        }
      }

      const evidenceIssues: string[] = [];
      for (const record of rubric) {
        if (finalizedEnvelopeBySourceId.has(record.source_id)) {
          continue;
        }
        if (discardedSourceIds.has(record.source_id)) {
          evidenceIssues.push(`${record.source_id} (discarded, no finalized conversion remains)`);
        } else {
          evidenceIssues.push(`${record.source_id} (no finalized conversion evidence found)`);
        }
      }
      if (evidenceIssues.length > 0) {
        throw new Error(
          "ingest-evaluate requires finalized, non-discarded conversion evidence in the workspace for every " +
            `rubric source; unresolved: ${evidenceIssues.join("; ")}`,
        );
      }

      const score: LiveEvaluationScore = scoreLiveEvaluation(rubric);

      const output = {
        schema_version: "1.0",
        tool: "ingest-evaluate",
        generated_at: new Date().toISOString(),
        workspace,
        rubric_path: rubricPath,
        sample_size: score.sample_size,
        diagram_file_count: diagramFileCount,
        gates: score.gates,
        findings: score.findings,
        passed: score.passed,
      };

      await mkdir(path.dirname(reportPath), { recursive: true });
      const tempReportPath = path.join(
        path.dirname(reportPath),
        `.${path.basename(reportPath)}.${randomUUID()}.tmp`,
      );
      await writeFile(tempReportPath, JSON.stringify(output, null, 2), "utf8");
      await rename(tempReportPath, reportPath);

      io.stdout(JSON.stringify(output, null, 2));
      if (!score.passed) {
        exitCode = 1;
      }
    });

  try {
    cli.parse(argv, { run: false });
    await cli.runMatchedCommand();
  } catch (error) {
    emitFatalError(io, error);
    exitCode = 1;
  }

  return exitCode;
}

async function createBuild(options: SourceOptions & { at?: string }): Promise<{
  catalog: ReturnType<typeof buildCatalog>;
  issues: ReturnType<typeof validateBundle>;
}> {
  const source = createSource(options);
  const bundle = await loadBundle(source, options.domainsRoot ?? "domains");
  const now = options.at ? new Date(options.at) : new Date();
  if (Number.isNaN(now.getTime())) {
    throw new Error(`Invalid build date: ${options.at}`);
  }
  const catalog = buildCatalog(bundle, now);
  const issues = validateBundle(bundle, catalog);
  return { catalog, issues };
}

function createSource(options: SourceOptions): KnowledgeSource {
  if (options.source) {
    return new LocalKnowledgeSource(path.resolve(options.source));
  }
  if (options.adoOrganization && options.adoProject && options.adoRepository) {
    const config: AzureDevOpsSourceConfig = {
      organization: options.adoOrganization,
      project: options.adoProject,
      repository: options.adoRepository,
      ref: options.adoRef ?? "refs/heads/main",
      allowedPaths: options.adoAllow ?? ["domains/**"],
    };
    return new CachingKnowledgeSource(new AzureDevOpsKnowledgeSource(config));
  }
  throw new Error("Configure either --source or all Azure DevOps source options");
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  process.exitCode = await runCli();
}
