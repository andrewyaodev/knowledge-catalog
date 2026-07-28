import type { SourceLocator, SourceStatus } from "./contracts.js";
import type { DuplicateCandidate } from "./duplicates.js";

/**
 * Everything one already-ingested source contributed to a batch, as
 * already-collected evidence (registry events, envelopes, duplicate
 * analysis) that a caller assembles *before* calling
 * {@link buildIngestReport}. This function never re-derives any of these
 * fields itself and never reads a snapshot, envelope, or registry file on
 * its own -- it only aggregates what it is given.
 */
export interface IngestReportSourceInput {
  sourceId: string;
  sourceVersionId: string;
  finalStatus: SourceStatus;
  format: string;
  inputBytes: number;
  markdownBytes: number | null;
  warnings: readonly string[];
  uncertainties: readonly string[];
  truncations: readonly string[];
  skippedElements: readonly string[];
  stagedCleanup: { removed: boolean; message?: string } | null;
}

export interface IngestReportProviderFailure {
  locator: SourceLocator;
  message: string;
}

export interface IngestReportProviderCallSummary {
  attempted: number;
  failures: readonly IngestReportProviderFailure[];
}

export interface IngestReportInput {
  ingestId: string;
  sources: readonly IngestReportSourceInput[];
  duplicateCandidates: readonly DuplicateCandidate[];
  providerCalls: IngestReportProviderCallSummary;
  proposedDomainIds: readonly string[];
  proposedKnowledgeIds: readonly string[];
  elapsedMs: number;
  peakRssBytes: number;
}

export interface IngestReportSourceSummary {
  sourceId: string;
  sourceVersionId: string;
  finalStatus: SourceStatus;
}

export interface IngestReportCleanupEntry {
  sourceId: string;
  sourceVersionId: string;
  removed: boolean;
  message?: string;
}

export interface IngestReport {
  ingestId: string;
  generatedAt: string;
  countsByStatus: Readonly<Record<string, number>>;
  countsByFormat: Readonly<Record<string, number>>;
  sources: readonly IngestReportSourceSummary[];
  totalInputBytes: number;
  totalMarkdownBytes: number;
  providerCalls: number;
  providerFailures: readonly IngestReportProviderFailure[];
  duplicateCandidates: readonly DuplicateCandidate[];
  warnings: readonly string[];
  uncertainties: readonly string[];
  truncations: readonly string[];
  skippedElements: readonly string[];
  stagedCleanup: readonly IngestReportCleanupEntry[];
  proposedDomainIds: readonly string[];
  proposedKnowledgeIds: readonly string[];
  elapsedMs: number;
  peakRssBytes: number;
  complete: boolean;
}

/**
 * The only two statuses with no further legal transition in
 * `IngestBatchCoordinator`'s lifecycle table (see `allowedTransitions` in
 * `batch.ts`, which is not exported so this set is re-derived here rather
 * than imported): `promoted` and `discarded`. Every other status --
 * including `failed` and `deferred` -- still has at least one legal next
 * step, so a source sitting in one of those has not actually finished yet,
 * even though it may look "done" at a glance. This is the only definition
 * of "terminal" this module uses.
 */
const TERMINAL_STATUSES: ReadonlySet<SourceStatus> = new Set<SourceStatus>([
  "promoted",
  "discarded",
]);

function tally(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/**
 * A pure, synchronous aggregation of one ingest batch's already-collected
 * evidence into a single honest report. Performs no I/O and trusts nothing
 * beyond what `input` supplies. `complete` is `true` only when every
 * source has reached a true terminal state (`promoted` or `discarded`); a
 * batch with even one source still `needs-review`, `failed`, `deferred`,
 * or otherwise mid-flight is always reported as incomplete, never as fully
 * successful. This report is evidence for a human reviewer, not governed
 * knowledge -- it never edits `domains/` and is not itself promoted.
 */
export function buildIngestReport(input: IngestReportInput): IngestReport {
  const countsByStatus: Record<string, number> = {};
  const countsByFormat: Record<string, number> = {};
  const sources: IngestReportSourceSummary[] = [];
  const stagedCleanup: IngestReportCleanupEntry[] = [];
  const warnings: string[] = [];
  const uncertainties: string[] = [];
  const truncations: string[] = [];
  const skippedElements: string[] = [];

  let totalInputBytes = 0;
  let totalMarkdownBytes = 0;
  // An empty batch has zero sources that reached a terminal state, so it
  // must never be reported complete (M4): `complete` starts `true` only
  // when there is at least one source to actually judge terminal.
  let complete = input.sources.length > 0;

  for (const source of input.sources) {
    tally(countsByStatus, source.finalStatus);
    tally(countsByFormat, source.format);
    sources.push({
      sourceId: source.sourceId,
      sourceVersionId: source.sourceVersionId,
      finalStatus: source.finalStatus,
    });

    totalInputBytes += source.inputBytes;
    if (source.markdownBytes !== null) {
      totalMarkdownBytes += source.markdownBytes;
    }

    warnings.push(...source.warnings);
    uncertainties.push(...source.uncertainties);
    truncations.push(...source.truncations);
    skippedElements.push(...source.skippedElements);

    if (source.stagedCleanup !== null) {
      stagedCleanup.push({
        sourceId: source.sourceId,
        sourceVersionId: source.sourceVersionId,
        removed: source.stagedCleanup.removed,
        // Only add the `message` key when one was actually supplied, so an
        // absent message stays absent rather than becoming an explicit
        // `message: undefined` key in the aggregated (and eventually
        // JSON-serialized) report.
        ...(source.stagedCleanup.message !== undefined
          ? { message: source.stagedCleanup.message }
          : {}),
      });
    }

    if (!TERMINAL_STATUSES.has(source.finalStatus)) {
      complete = false;
    }
  }

  return {
    ingestId: input.ingestId,
    generatedAt: new Date().toISOString(),
    countsByStatus,
    countsByFormat,
    sources,
    totalInputBytes,
    totalMarkdownBytes,
    providerCalls: input.providerCalls.attempted,
    providerFailures: input.providerCalls.failures,
    duplicateCandidates: input.duplicateCandidates,
    warnings,
    uncertainties,
    truncations,
    skippedElements,
    stagedCleanup,
    proposedDomainIds: input.proposedDomainIds,
    proposedKnowledgeIds: input.proposedKnowledgeIds,
    elapsedMs: input.elapsedMs,
    peakRssBytes: input.peakRssBytes,
    complete,
  };
}
