import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import {
  MAX_BATCH_BYTES,
  MAX_SOURCE_BYTES,
  ingestBatchSchema,
  sourceEnvelopeSchema,
  validateBatchBytes,
  type RegistryEvent,
  type SourceLocator,
  type SourceStatus,
} from "./contracts.js";
import { writeConversionRequest } from "./conversion.js";
import { hashFile } from "./fingerprints.js";
import {
  LocalIngestProvider,
  ProviderStageError,
  type ProviderPolicy,
  type SourceProvider,
  type StagedSource,
} from "./providers.js";
import type { JsonlIngestRegistry } from "./registry.js";

/**
 * Legal append-only status transitions for a single source version. Every
 * lifecycle-changing method on `IngestBatchCoordinator` appends exactly one
 * durable registry event per call and refuses to append an event whose
 * `from_status`/`to_status` pair is not listed here. The very first event of
 * a source version is a special case handled separately: its `from_status`
 * is `null` and the only legal `to_status` is `"discovered"`.
 *
 * Intentional design note: `fingerprinted` and `converting` deliberately do
 * NOT list `discarded` as a legal `to_status`. A source version that is
 * merely staged (`fingerprinted`) or actively being converted (`converting`)
 * cannot be discarded/cleaned up -- only a source version that has reached a
 * terminal or paused outcome (`converted`, `needs-review`, `failed`,
 * `deferred`, `promotion-proposed`) can be. This prevents `ingest-cleanup`
 * from ever deleting staged bytes that an in-flight conversion could still
 * be reading, or from discarding a source version that has not yet had a
 * chance to fail or succeed. Do not widen either of these two lists to add
 * `discarded` without an explicit, reviewed change to the approved lifecycle
 * design -- see `isLegalTransition`'s non-regression test coverage.
 */
const allowedTransitions: Readonly<Record<SourceStatus, readonly SourceStatus[]>> = {
  discovered: ["fingerprinted", "failed"],
  fingerprinted: ["already-ingested", "converting", "needs-review", "failed"],
  "already-ingested": ["promotion-proposed", "deferred"],
  converting: ["converted", "needs-review", "failed"],
  converted: ["promotion-proposed", "deferred", "discarded"],
  "needs-review": ["converting", "promotion-proposed", "deferred", "discarded"],
  failed: ["converting", "discarded"],
  "promotion-proposed": ["promoted", "deferred", "discarded"],
  promoted: [],
  deferred: ["promotion-proposed", "discarded"],
  discarded: [],
};

/**
 * Pure legality check for a single durable status transition, shared by
 * `IngestBatchCoordinator.assertLegalTransition` (which throws) and by any
 * external reader -- such as `ingest-validate`'s evidence-graph validator --
 * that needs to replay and validate a source version's recorded history
 * without duplicating this transition table. `fromStatus === null` means
 * "this is the very first event for the source version", whose only legal
 * `toStatus` is `"discovered"`.
 */
export function isLegalTransition(fromStatus: SourceStatus | null, toStatus: SourceStatus): boolean {
  if (fromStatus === null) {
    return toStatus === "discovered";
  }
  return allowedTransitions[fromStatus].includes(toStatus);
}

/**
 * The Copilot product `prepare()` records as the intended converter when it
 * durably writes each new source version's per-version request JSON (see
 * `writeConversionRequest` in `./conversion.js`). Every current caller of
 * this coordinator (the CLI's `ingest-prepare` command) uses exactly this
 * value; there is no operator-facing option to choose the other supported
 * value (`"microsoft-365-copilot"`) yet, so hardcoding it here keeps
 * `prepare()`'s own request-writing behavior identical to what `cli.ts`
 * already produced before this durable-evidence write moved here.
 */
const DEFAULT_COPILOT_PRODUCT = "github-copilot" as const;

/**
 * Statuses that represent durable evidence a source version was actually
 * converted (or deliberately deferred past conversion), and so may be
 * recognized as an exact reuse match. Reaching `fingerprinted` only proves a
 * source's bytes were staged and hashed -- it does *not* prove a conversion
 * ever ran, so `fingerprinted` (and transient/negative statuses such as
 * `converting`, `needs-review`, `failed`, and `discarded`) are deliberately
 * excluded: a match still sitting at one of those statuses must go through
 * conversion like any other new source.
 */
const REUSE_ELIGIBLE_STATUSES: ReadonlySet<SourceStatus> = new Set<SourceStatus>([
  "converted",
  "already-ingested",
  "promotion-proposed",
  "promoted",
  "deferred",
]);

/**
 * A minimal, self-contained report of which source versions a conversion
 * pass actually produced output for. `markConversionDurable` requires the
 * source version it is about to mark durable (and subsequently allowed to
 * delete staged bytes for) to appear in this report -- it is not enough for
 * an envelope to merely claim conversion happened.
 */
export interface ConversionReport {
  readonly sourceVersionIds: readonly string[];
}

/**
 * Describes one source that `prepare` staged and fingerprinted and that now
 * needs an actual conversion pass (owned by a later task). `envelopePath` is
 * a reserved, deterministic location for the eventual `SourceEnvelope` this
 * conversion produces -- `prepare` never writes to it, because a
 * schema-valid envelope cannot exist before conversion has actually run
 * (`sourceEnvelopeSchema`'s `conversion` block requires fields such as
 * `markdown_sha256` and `summary` that simply do not exist yet).
 */
export interface ConversionRequest {
  ingestId: string;
  sourceId: string;
  sourceVersionId: string;
  stagedPath: string;
  envelopePath: string;
  requestedFormat: string;
}

export interface PreparedBatch {
  requests: ConversionRequest[];
  reused: Array<{ sourceId: string; sourceVersionId: string }>;
  failures: Array<{ locator: SourceLocator; message: string; retainedInputPath: string }>;
}

/**
 * The on-disk, snake_case shape of one `requests[]` entry in a batch's
 * aggregate `manifest.yaml`. Exported so `cli.ts`'s `findDurableConversionRequest`
 * can parse the exact same shape `writeManifest` produces, rather than
 * maintaining its own duplicate, potentially-drifting copy.
 */
export interface DurableManifestRequestEntry {
  source_id: string;
  source_version_id: string;
  staged_path: string;
  envelope_path: string;
  requested_format: string;
}

/** The on-disk shape of one `reused[]` entry in a batch's aggregate `manifest.yaml`. */
export interface DurableManifestReusedEntry {
  source_id: string;
  source_version_id: string;
}

/** The on-disk shape of one `failures[]` entry in a batch's aggregate `manifest.yaml`. */
export interface DurableManifestFailureEntry {
  locator: SourceLocator;
  message: string;
  retained_input_path: string;
}

/** The authoritative, on-disk contract for a batch's aggregate `manifest.yaml`, as both written by `writeManifest` and read back by `cli.ts`. */
export interface DurableManifestDocument {
  schema_version: "1.0";
  ingest_id: string;
  generated_at: string;
  requests: DurableManifestRequestEntry[];
  reused: DurableManifestReusedEntry[];
  failures: DurableManifestFailureEntry[];
}

/**
 * Merges `incoming` entries into `existing`, keyed by `keyFn`, preserving
 * every existing entry unchanged and appending only genuinely new keys.
 * Used by `writeManifest` so a repeated `prepare()` call against the same
 * `ingest_id` never causes an earlier call's durable entries to vanish from
 * the aggregate manifest.
 */
function mergeManifestEntries<T>(
  existing: readonly T[],
  incoming: readonly T[],
  keyFn: (item: T) => string,
): T[] {
  const seenKeys = new Set(existing.map(keyFn));
  const merged = [...existing];
  for (const item of incoming) {
    const key = keyFn(item);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/** Maps each `SourceLocator["kind"]` this coordinator should recognize to the provider that stages it. */
export type ProviderRegistry = ReadonlyMap<SourceLocator["kind"], SourceProvider>;

/** Identifies the source version a lifecycle call applies to and the status it is currently in. */
export interface TransitionInput {
  sourceId: string;
  sourceVersionId: string;
  ingestId: string;
  fromStatus: SourceStatus;
}

/**
 * Coordinates a single ingest batch end-to-end: selects the provider for
 * each source locator, enforces the Task 1 batch/file size ceilings against
 * actual staged bytes (with a coordinator-level defense-in-depth check on
 * top of whatever the provider itself enforces), recognizes an exact prior
 * ingestion idempotently, and only ever appends legal, durable lifecycle
 * transitions.
 *
 * Every lifecycle-changing call is authoritative against the registry's own
 * history, not merely against a caller-claimed `fromStatus`: before
 * appending, this coordinator looks up the exact `(sourceId,
 * sourceVersionId)`'s actual latest recorded status and rejects the call if
 * the caller's claim disagrees. This closes the door on stale or replayed
 * transitions (e.g. retrying a call against a source version that has
 * already legally advanced) and on a caller minting history that never
 * happened (e.g. claiming a source version was already `fingerprinted`
 * when its actual first event has not even been recorded).
 *
 * `markConversionDurable` and `discardStagedSource` never trust a supplied
 * `stagedPath` at face value: both resolve the *canonical* staged path
 * recorded in that exact source version's own registry history and require
 * the supplied path to match it exactly before any append or delete can
 * happen. This prevents one in-bound source's staged file from being used
 * to delete another's, and prevents deleting a file that was never
 * registered as staged at all.
 *
 * This coordinator never deletes an upstream source -- every provider only
 * ever writes into the staging root passed to it. Ordinary staged bytes
 * (redundant duplicates left over from an already-durable reuse aside) are
 * retained by default so that cleanup stays explicit, owned, and auditable
 * through `markConversionDurable` and `discardStagedSource`. The one
 * exception is exact reuse: once a source version is durably recognized as
 * already converted (or further along), the coordinator immediately removes
 * the redundant staged copy it just made so that repeated runs never
 * accumulate orphaned files. If that removal itself fails, the coordinator
 * fails closed -- it durably records the failure (with the retained,
 * un-removable path) instead of ever reporting reuse as if cleanup
 * succeeded.
 */
export class IngestBatchCoordinator {
  public constructor(
    private readonly root: string,
    private readonly registry: JsonlIngestRegistry,
    private readonly providers: ProviderRegistry,
  ) {}

  /** Convenience factory wiring only a `LocalIngestProvider`, bounded by the Task 1 per-source ceiling (`MAX_SOURCE_BYTES`). */
  public static localOnly(root: string, registry: JsonlIngestRegistry): IngestBatchCoordinator {
    const policy: ProviderPolicy = {
      maxSourceBytes: MAX_SOURCE_BYTES,
      allowedHttpHosts: [],
      maxRedirects: 0,
      requestTimeoutMs: 30_000,
    };
    return new IngestBatchCoordinator(
      root,
      registry,
      new Map<SourceLocator["kind"], SourceProvider>([["local", new LocalIngestProvider(policy)]]),
    );
  }

  /**
   * Stages every source in `batchInput`, independently isolating failures so
   * one bad file never blocks the rest of the batch. For each source: the
   * cumulative batch byte ceiling is checked against the actual staged
   * bytes (not declared/advertised lengths) *before* any reuse decision, so
   * every completed staged copy -- including ones about to be recognized as
   * an exact reuse -- counts toward the 2GB ceiling; a coordinator-level
   * defense-in-depth check also rejects any single staged source over the
   * per-source ceiling independent of what the provider itself enforced.
   * Exact prior ingestions (matched by canonical locator + raw SHA-256
   * *and* whose matched source version's actual latest registry status
   * represents durable converted evidence -- `converted`,
   * `already-ingested`, `promotion-proposed`, `promoted`, or `deferred`)
   * are reported under `reused` without creating any new registry state,
   * and the redundant copy this call just staged is removed immediately so
   * reruns never accumulate orphaned files; if that removal fails, the
   * source fails closed into `failures` with the retained (still
   * un-removable) path rather than ever reporting reuse as clean. A match
   * whose latest status is merely `fingerprinted` (or any other
   * non-durable status) is treated as new: it gets its own `discovered`
   * then `fingerprinted` event pair and a minted `ConversionRequest`, same
   * as any genuinely new or changed source. Anything that fails is
   * retained (never deleted) and reported under `failures` with a real,
   * accessible path to its evidence.
   */
  public async prepare(batchInput: unknown): Promise<PreparedBatch> {
    const batch = ingestBatchSchema.parse(batchInput);
    const stagingRoot = this.stagingRootFor(batch.ingest_id);
    await mkdir(stagingRoot, { recursive: true });

    const requests: ConversionRequest[] = [];
    const reused: Array<{ sourceId: string; sourceVersionId: string }> = [];
    const failures: Array<{ locator: SourceLocator; message: string; retainedInputPath: string }> = [];
    let stagedBytesTotal = 0;

    for (const { locator } of batch.sources) {
      let staged: StagedSource | undefined;
      try {
        const provider = this.providers.get(locator.kind);
        if (!provider) {
          throw new Error(`No ingest provider is configured for locator kind "${locator.kind}"`);
        }

        staged = await provider.stage(locator, stagingRoot);

        // Coordinator-level defense in depth: enforce the per-source
        // ceiling against the actual staged byte size regardless of what
        // the provider itself already enforced.
        validateBatchBytes([staged.byteSize]);

        // Every completed staged copy counts toward the cumulative batch
        // ceiling *before* any reuse decision is made -- reuse only skips
        // creating new registry state, it never skips having consumed
        // batch capacity to stage the (redundant) bytes in the first
        // place.
        const projectedTotal = stagedBytesTotal + staged.byteSize;
        if (projectedTotal > MAX_BATCH_BYTES) {
          // These bytes were legitimately staged; retain them like any
          // other failure rather than deleting on this coordinator's own
          // initiative.
          throw new Error(
            `Batch exceeds the maximum allowed total of ${MAX_BATCH_BYTES} staged bytes`,
          );
        }
        stagedBytesTotal = projectedTotal;

        const reusable = this.findReusableSourceVersion(staged.canonicalLocator, staged.rawSha256);
        if (reusable) {
          // An exact prior ingestion already durably exists -- report it
          // idempotently and remove the redundant copy just staged so
          // reruns never accumulate orphaned files. If that removal
          // fails, fail closed: durably record the failure (retaining
          // the un-removable path) rather than ever claiming clean reuse.
          try {
            await rm(staged.stagedPath, { force: true });
          } catch (cleanupError) {
            const cleanupMessage =
              cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
            const failedSourceId = `source:${randomUUID()}`;
            const failedSourceVersionId = `source-version:${randomUUID()}`;
            const reason =
              `Matched existing durable evidence for source version ` +
              `${reusable.sourceVersionId}, but the redundant staged copy at ` +
              `${staged.stagedPath} could not be removed: ${cleanupMessage}`;
            await this.appendTransition({
              sourceId: failedSourceId,
              sourceVersionId: failedSourceVersionId,
              ingestId: batch.ingest_id,
              fromStatus: null,
              toStatus: "discovered",
              detail: { locator, canonical_locator: staged.canonicalLocator },
            });
            await this.appendTransition({
              sourceId: failedSourceId,
              sourceVersionId: failedSourceVersionId,
              ingestId: batch.ingest_id,
              fromStatus: "discovered",
              toStatus: "failed",
              detail: { reason, staged_path: staged.stagedPath },
            });
            throw new Error(reason);
          }

          reused.push(reusable);
          continue;
        }

        const sourceId = `source:${randomUUID()}`;
        const sourceVersionId = `source-version:${randomUUID()}`;

        await this.appendTransition({
          sourceId,
          sourceVersionId,
          ingestId: batch.ingest_id,
          fromStatus: null,
          toStatus: "discovered",
          detail: { locator, canonical_locator: staged.canonicalLocator },
        });
        await this.appendTransition({
          sourceId,
          sourceVersionId,
          ingestId: batch.ingest_id,
          fromStatus: "discovered",
          toStatus: "fingerprinted",
          detail: {
            canonical_locator: staged.canonicalLocator,
            raw_sha256: staged.rawSha256,
            byte_size: staged.byteSize,
            mime_type: staged.mimeType,
            extension: staged.extension,
            staged_path: staged.stagedPath,
            // Optional provenance fields (backward compatible: absent on registries written
            // before real HTTPS/Azure DevOps providers existed). `cli.ts`'s
            // `buildFinalizeMetadata` reads these to populate the envelope's `provider` block
            // with the actual staging provider's identity instead of assuming `local`.
            provider_kind: locator.kind,
            original_locator: staged.originalLocator,
            provider_item_id: staged.providerItemId,
            repository: staged.repository,
            ref_or_commit: staged.refOrCommit,
            git_object_id: staged.gitObjectId,
            etag: staged.etag,
            last_modified: staged.lastModified,
            source_date: staged.sourceDate,
          },
        });

        const conversionRequest: ConversionRequest = {
          ingestId: batch.ingest_id,
          sourceId,
          sourceVersionId,
          stagedPath: staged.stagedPath,
          envelopePath: this.envelopePathFor(sourceId, sourceVersionId),
          requestedFormat: staged.mimeType,
        };

        // Durable per-version request evidence is written here, inside the
        // per-source loop -- before this call's aggregate manifest is ever
        // written (see `writeManifest` below) -- so it is registry-authoritative
        // recovery evidence for `ingest-finalize`/`ingest-finalize
        // --terminal-failure` even if the aggregate manifest is later
        // replaced by a subsequent `prepare()` call for the same ingest_id,
        // corrupted, or never written at all because the process crashed
        // partway through this batch.
        await writeConversionRequest({
          root: this.root,
          request: conversionRequest,
          copilotProduct: DEFAULT_COPILOT_PRODUCT,
        });

        requests.push(conversionRequest);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const retainedInputPath = await this.resolveRetainedInputPath(
          stagingRoot,
          locator,
          message,
          staged,
          error,
        );
        failures.push({ locator, message, retainedInputPath });
      }
    }

    const prepared: PreparedBatch = { requests, reused, failures };
    await this.writeManifest(batch.ingest_id, prepared);
    return prepared;
  }

  /** Records that a `fingerprinted` (or `needs-review`/`failed`) source version has begun conversion. */
  public async markConverting(input: TransitionInput): Promise<RegistryEvent> {
    return this.appendTransition({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      ingestId: input.ingestId,
      fromStatus: input.fromStatus,
      toStatus: "converting",
      detail: {},
    });
  }

  /** Records a failure. Never deletes a staged binary -- failed evidence is retained until explicit cleanup. */
  public async markFailed(input: TransitionInput & { reason: string }): Promise<RegistryEvent> {
    return this.appendTransition({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      ingestId: input.ingestId,
      fromStatus: input.fromStatus,
      toStatus: "failed",
      detail: { reason: input.reason },
    });
  }

  /**
   * Records that an accepted source version has durably been proposed for
   * governed-domain promotion. This is the authoritative lifecycle
   * counterpart to `ingest-propose` writing its proposal/review files to
   * disk -- callers should append this event only after those files have
   * themselves durably succeeded, and only for source versions the proposal
   * actually accepted. Retrying with the exact same already-recorded
   * `fromStatus` is refused (idempotent no-op is the caller's
   * responsibility to detect via the registry before calling this again),
   * since `"promotion-proposed" -> "promotion-proposed"` is not a legal
   * transition.
   */
  public async markPromotionProposed(input: TransitionInput): Promise<RegistryEvent> {
    return this.appendTransition({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      ingestId: input.ingestId,
      fromStatus: input.fromStatus,
      toStatus: "promotion-proposed",
      detail: {},
    });
  }

  /**
   * Marks a source version durably converted and only then removes the
   * staged binary this coordinator owns. Every one of the following must
   * hold, in order, before any deletion is even attempted:
   *
   * 1. `envelope` parses through `sourceEnvelopeSchema` -- a malformed
   *    record can never be treated as durable proof of conversion.
   * 2. The converted snapshot named by `snapshotPath` actually exists.
   * 3. That snapshot's own bytes hash to the envelope's recorded
   *    `markdown_sha256` -- guards against a stale or mismatched snapshot.
   * 4. `conversionReport` actually accounted for this exact source version.
   * 5. The `converted` registry event has reached durable storage
   *    (`registry.append` awaits `handle.sync()` before resolving).
   *
   * Only after all five hold is the staged binary removed, and only after
   * resolving it and confirming it remains within the managed staging root.
   */
  public async markConversionDurable(input: {
    sourceId: string;
    sourceVersionId: string;
    ingestId: string;
    fromStatus: SourceStatus;
    stagedPath: string;
    snapshotPath: string;
    envelope: unknown;
    conversionReport: ConversionReport;
  }): Promise<RegistryEvent> {
    const envelope = sourceEnvelopeSchema.parse(input.envelope);

    await access(input.snapshotPath);

    const snapshotHash = await hashFile(input.snapshotPath);
    if (snapshotHash !== envelope.conversion.markdown_sha256) {
      throw new Error(
        `Snapshot at ${input.snapshotPath} does not match the envelope's recorded markdown_sha256`,
      );
    }

    if (!input.conversionReport.sourceVersionIds.includes(input.sourceVersionId)) {
      throw new Error(
        `Conversion report does not account for source version ${input.sourceVersionId}`,
      );
    }

    // Resolved and ownership-checked BEFORE the durable append: if this
    // coordinator cannot legally delete `stagedPath` -- because it falls
    // outside the managed staging root, or does not match the canonical
    // `staged_path` this exact source version's own registry history
    // recorded -- it must not record a "converted" event promising that it
    // did.
    const ownedStagedPath = this.assertOwnedStagedPath({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      stagedPath: input.stagedPath,
    });

    const event = await this.appendTransition({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      ingestId: input.ingestId,
      fromStatus: input.fromStatus,
      toStatus: "converted",
      detail: { snapshot_path: input.snapshotPath },
    });

    await rm(ownedStagedPath, { force: true });

    return event;
  }

  /**
   * Read-only preflight for the lifecycle legality {@link
   * markConversionDurable} itself only re-verifies as its very last step,
   * via {@link appendTransition}. Confirms -- without recording anything --
   * that the exact source version's own actual latest recorded registry
   * status is `converting` and that `converting -> converted` is a legal
   * transition per {@link allowedTransitions}.
   *
   * A caller such as `finalizeConversionSubmission` writes a snapshot, an
   * envelope, and a durable report row well before it ever calls
   * `markConversionDurable`. If lifecycle legality were only checked at
   * that final step, a wrong-lifecycle call -- for example a replayed or
   * duplicate submission for a source version that has already moved past
   * `converting` -- would still leave that snapshot, envelope, and report
   * row behind on disk even though the registry event itself is correctly
   * refused. Calling this first, before any of those writes happen,
   * ensures a rejected call leaves zero durable evidence rather than
   * merely refusing to record the final `converted` event.
   */
  public verifyConvertingToConvertedIsLegal(input: {
    sourceId: string;
    sourceVersionId: string;
  }): void {
    const latestEvent = this.latestEventForVersion(input.sourceId, input.sourceVersionId);
    const actualStatus: SourceStatus | null = latestEvent ? latestEvent.to_status : null;
    if (actualStatus !== "converting") {
      const actualDescription = actualStatus === null ? "no recorded status" : `"${actualStatus}"`;
      throw new Error(
        `Source version "${input.sourceVersionId}" cannot be converted: its actual latest ` +
          `recorded status is ${actualDescription}, not "converting". This may indicate a ` +
          `replayed or duplicate conversion submission.`,
      );
    }
    this.assertLegalTransition(actualStatus, "converted");
  }

  /**
   * Explicitly discards a staged source version: requires the exact source
   * version to discard, only ever removes a path that resolves within the
   * managed staging root, and records the `discarded` event durably before
   * that removal takes place.
   */
  public async discardStagedSource(input: {
    sourceId: string;
    sourceVersionId: string;
    ingestId: string;
    fromStatus: SourceStatus;
    stagedPath: string;
    reason: string;
  }): Promise<RegistryEvent> {
    // Resolved and ownership-checked BEFORE the durable append: if this
    // coordinator cannot legally delete `stagedPath` -- because it falls
    // outside the managed staging root, or does not match the canonical
    // `staged_path` this exact source version's own registry history
    // recorded -- it must not record a "discarded" event promising that it
    // did.
    const ownedStagedPath = this.assertOwnedStagedPath({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      stagedPath: input.stagedPath,
    });

    const event = await this.appendTransition({
      sourceId: input.sourceId,
      sourceVersionId: input.sourceVersionId,
      ingestId: input.ingestId,
      fromStatus: input.fromStatus,
      toStatus: "discarded",
      detail: { reason: input.reason },
    });

    await rm(ownedStagedPath, { force: true });

    return event;
  }

  private async appendTransition(input: {
    sourceId: string;
    sourceVersionId: string;
    ingestId: string;
    fromStatus: SourceStatus | null;
    toStatus: SourceStatus;
    detail: Record<string, unknown>;
  }): Promise<RegistryEvent> {
    this.assertMatchesRegistryHistory(input.sourceId, input.sourceVersionId, input.fromStatus);
    this.assertLegalTransition(input.fromStatus, input.toStatus);

    const event: RegistryEvent = {
      schema_version: "1.0",
      event_id: `event:${randomUUID()}`,
      recorded_at: new Date().toISOString(),
      source_id: input.sourceId,
      source_version_id: input.sourceVersionId,
      ingest_id: input.ingestId,
      from_status: input.fromStatus,
      to_status: input.toStatus,
      detail: input.detail,
    };

    await this.registry.append(event);
    return event;
  }

  /**
   * Finds the exact `(sourceId, sourceVersionId)`'s own latest recorded
   * event, if any -- the sole source of truth for "what status is this
   * source version actually in right now". A source version may share its
   * `sourceId` with other versions across separate ingests of the same
   * underlying document, so this always filters by the exact version id,
   * never merely the source id.
   */
  private latestEventForVersion(sourceId: string, sourceVersionId: string): RegistryEvent | undefined {
    const events = this.registry.eventsForSource(sourceId);
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]!;
      if (event.source_version_id === sourceVersionId) {
        return event;
      }
    }
    return undefined;
  }

  /**
   * Rejects a transition whose caller-claimed `fromStatus` disagrees with
   * the exact source version's own actual latest recorded status. This is
   * what makes every lifecycle transition registry-history-authoritative
   * rather than merely caller-asserted: it closes the door on stale or
   * replayed calls against a source version that has already legally
   * advanced, on a wrong-source-version mixup, and on a caller inventing
   * history that was never actually recorded (including claiming a source
   * version was already fingerprinted when it has no recorded history at
   * all).
   */
  private assertMatchesRegistryHistory(
    sourceId: string,
    sourceVersionId: string,
    claimedFromStatus: SourceStatus | null,
  ): void {
    const latest = this.latestEventForVersion(sourceId, sourceVersionId);
    const actualStatus: SourceStatus | null = latest ? latest.to_status : null;

    if (actualStatus !== claimedFromStatus) {
      const claimedText = claimedFromStatus === null ? "null" : `"${claimedFromStatus}"`;
      const actualText = actualStatus === null ? "null" : `"${actualStatus}"`;
      throw new Error(
        `Registry history for source version "${sourceVersionId}" does not match the claimed prior status: ` +
          `caller claimed fromStatus ${claimedText}, but the actual latest recorded status is ${actualText}`,
      );
    }
  }

  /**
   * Resolves the *canonical* staged path this exact source version's own
   * registry history actually recorded (from its `fingerprinted` event's
   * `detail.staged_path`, which remains the authoritative record even after
   * later events such as `converting` or `discarded` are appended). Never
   * trusts a caller-supplied path at face value.
   */
  private findCanonicalStagedPath(sourceId: string, sourceVersionId: string): string {
    const events = this.registry.eventsForSource(sourceId);
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]!;
      if (event.source_version_id !== sourceVersionId) {
        continue;
      }
      const stagedPath = event.detail.staged_path;
      if (typeof stagedPath === "string" && stagedPath.length > 0) {
        return stagedPath;
      }
    }
    throw new Error(`No registry history records a staged_path for source version "${sourceVersionId}"`);
  }

  /**
   * Requires a caller-supplied staged path to both fall within the managed
   * staging root AND equal the canonical `staged_path` this exact source
   * version's own registry history recorded, before any caller is allowed
   * to append a durable event promising a delete or to actually perform
   * one. This is what prevents one in-bound source's staged file from
   * being used to delete another in-bound source's file, and prevents
   * deleting a file that was never registered as staged at all.
   */
  private assertOwnedStagedPath(input: {
    sourceId: string;
    sourceVersionId: string;
    stagedPath: string;
  }): string {
    const resolvedSupplied = this.assertWithinStagingRoot(input.stagedPath);

    const canonicalStagedPath = this.findCanonicalStagedPath(input.sourceId, input.sourceVersionId);
    const resolvedCanonical = path.resolve(canonicalStagedPath);

    if (resolvedSupplied !== resolvedCanonical) {
      throw new Error(
        `Supplied staged path "${input.stagedPath}" does not match the canonical staged_path recorded ` +
          `for source version "${input.sourceVersionId}"`,
      );
    }

    return resolvedSupplied;
  }

  /**
   * Finds an existing source version whose exact canonical locator and raw
   * SHA-256 already appear in the durable registry, but only reports it as
   * reusable when that source version's own actual *latest* recorded
   * status represents durable converted evidence
   * (`REUSE_ELIGIBLE_STATUSES`). Reaching `fingerprinted` alone is not
   * enough: a match still sitting at `fingerprinted` (or any other
   * non-durable status such as `converting`, `needs-review`, `failed`, or
   * `discarded`) must go through conversion like any other source.
   */
  private findReusableSourceVersion(
    canonicalLocator: string,
    rawSha256: string,
  ): { sourceId: string; sourceVersionId: string } | undefined {
    for (const event of this.registry.allEvents()) {
      if (
        event.to_status !== "fingerprinted" ||
        event.detail.canonical_locator !== canonicalLocator ||
        event.detail.raw_sha256 !== rawSha256
      ) {
        continue;
      }

      const latest = this.latestEventForVersion(event.source_id, event.source_version_id);
      if (latest && REUSE_ELIGIBLE_STATUSES.has(latest.to_status)) {
        return { sourceId: event.source_id, sourceVersionId: event.source_version_id };
      }
    }
    return undefined;
  }

  private assertLegalTransition(fromStatus: SourceStatus | null, toStatus: SourceStatus): void {
    if (fromStatus === null) {
      if (toStatus !== "discovered") {
        throw new Error(
          `Illegal transition: a source version's first event must be "discovered", not "${toStatus}"`,
        );
      }
      return;
    }

    if (!isLegalTransition(fromStatus, toStatus)) {
      throw new Error(`Illegal transition: "${fromStatus}" -> "${toStatus}" is not permitted`);
    }
  }

  /** Prefers a real retained file over ever fabricating one: a `ProviderStageError`'s path, then a successfully staged file, and only as a last resort a tombstone recording what was attempted. */
  private async resolveRetainedInputPath(
    stagingRoot: string,
    locator: SourceLocator,
    message: string,
    staged: StagedSource | undefined,
    error: unknown,
  ): Promise<string> {
    if (error instanceof ProviderStageError && error.retainedInputPath) {
      return error.retainedInputPath;
    }
    if (staged) {
      return staged.stagedPath;
    }
    return this.writeFailureTombstone(stagingRoot, locator, message);
  }

  private async writeFailureTombstone(
    stagingRoot: string,
    locator: SourceLocator,
    message: string,
  ): Promise<string> {
    const failedDir = path.join(stagingRoot, "failed");
    await mkdir(failedDir, { recursive: true });
    const tombstonePath = path.join(failedDir, `${randomUUID()}.json`);
    await writeFile(
      tombstonePath,
      JSON.stringify({ locator, message, recordedAt: new Date().toISOString() }, null, 2),
      "utf8",
    );
    return tombstonePath;
  }

  /**
   * Writes this call's aggregate `manifest.yaml`, merging with whatever an
   * earlier `prepare()` call for the exact same `ingest_id` already wrote
   * rather than replacing it outright. A second invocation against an
   * in-progress batch (for example staging additional sources, or a
   * benign retry after some other step failed) must never cause an
   * earlier, still-durable `fingerprinted` source version to disappear
   * from the aggregate manifest -- it remains in the append-only registry
   * regardless, but a manifest-only lookup (the historical, defense-in-depth
   * fallback in `cli.ts`'s `findDurableConversionRequest`) would otherwise
   * lose track of it. Entries are deduplicated by their natural identity
   * (`source_version_id` for requests/reused, since a source version is
   * never legitimately re-fingerprinted under the same id); an existing
   * entry always wins over an incoming one of the same key, since it
   * represents evidence that was already durable before this call began.
   * An unreadable or unparsable existing manifest is treated the same as a
   * missing one -- this manifest is merely a best-effort aggregate index,
   * never the sole source of truth, so a corrupt leftover must not
   * permanently block every future `prepare()` call for this ingest_id.
   */
  private async writeManifest(ingestId: string, prepared: PreparedBatch): Promise<void> {
    const batchDir = path.join(this.root, "ingest", "batches", idSuffix(ingestId));
    await mkdir(batchDir, { recursive: true });
    const manifestPath = path.join(batchDir, "manifest.yaml");
    const tempPath = path.join(batchDir, `.manifest-${randomUUID()}.yaml.tmp`);

    const existing = await this.readExistingManifest(manifestPath);

    const requests = mergeManifestEntries(
      existing?.requests ?? [],
      prepared.requests.map((request) => ({
        source_id: request.sourceId,
        source_version_id: request.sourceVersionId,
        staged_path: request.stagedPath,
        envelope_path: request.envelopePath,
        requested_format: request.requestedFormat,
      })),
      (entry) => entry.source_version_id,
    );
    const reused = mergeManifestEntries(
      existing?.reused ?? [],
      prepared.reused.map((entry) => ({
        source_id: entry.sourceId,
        source_version_id: entry.sourceVersionId,
      })),
      (entry) => entry.source_version_id,
    );
    // Failures have no durable identity to key on (a failed source is never
    // assigned a source/source-version id), so prior and new failures are
    // simply preserved and appended in call order.
    const failures = [
      ...(existing?.failures ?? []),
      ...prepared.failures.map((failure) => ({
        locator: failure.locator,
        message: failure.message,
        retained_input_path: failure.retainedInputPath,
      })),
    ];

    const document: DurableManifestDocument = {
      schema_version: "1.0",
      ingest_id: ingestId,
      generated_at: new Date().toISOString(),
      requests,
      reused,
      failures,
    };

    await writeFile(tempPath, stringifyYaml(document), "utf8");
    await rename(tempPath, manifestPath);
  }

  /** Reads and parses an existing `manifest.yaml`, or returns `null` if it is missing, unreadable, or fails to parse. */
  private async readExistingManifest(manifestPath: string): Promise<DurableManifestDocument | null> {
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      return null;
    }
    try {
      return parseYaml(raw) as DurableManifestDocument;
    } catch {
      return null;
    }
  }

  private stagingRootFor(ingestId: string): string {
    return path.join(this.root, "staging", idSuffix(ingestId));
  }

  /**
   * Keys every snapshot/envelope pair by *both* the source id and the
   * exact source version id, never by source id alone: a source id can be
   * shared across separate source versions of the same underlying
   * document (see {@link latestEventForVersion}'s docstring), and a
   * source-id-only path would let a newer version's durable snapshot and
   * envelope silently overwrite an older version's already-durable
   * evidence the moment both existed on disk at once.
   */
  private envelopePathFor(sourceId: string, sourceVersionId: string): string {
    return path.join(
      this.root,
      "ingest",
      "snapshots",
      idSuffix(sourceId),
      idSuffix(sourceVersionId),
      "envelope.json",
    );
  }

  /** Resolves `candidatePath` and confirms it falls strictly within `root`/`staging` before any caller is allowed to delete it. */
  private assertWithinStagingRoot(candidatePath: string): string {
    const stagingRoot = path.resolve(this.root, "staging");
    const resolved = path.resolve(candidatePath);
    const relative = path.relative(stagingRoot, resolved);

    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Refusing to delete a path outside the managed staging root: ${candidatePath}`);
    }

    return resolved;
  }
}

/** Strips a `prefix:` off an id (e.g. `source:<uuid>` -> `<uuid>`) so ids are safe to use as filesystem path segments -- notably on Windows, where `:` is not a legal path character. */
function idSuffix(prefixedId: string): string {
  const separatorIndex = prefixedId.indexOf(":");
  return separatorIndex === -1 ? prefixedId : prefixedId.slice(separatorIndex + 1);
}
