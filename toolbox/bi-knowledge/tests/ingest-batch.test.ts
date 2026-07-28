import { describe, expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { parse as parseYaml } from "yaml";

import { IngestBatchCoordinator, isLegalTransition, type ProviderRegistry } from "../src/ingest/batch.js";
import { MAX_SOURCE_BYTES, type SourceLocator } from "../src/ingest/contracts.js";
import {
  LocalIngestProvider,
  type ProviderPolicy,
  type SourceProvider,
  type StagedSource,
} from "../src/ingest/providers.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";

/** Stages the real bytes of a local file but reports a caller-chosen `byteSize`, so batch-byte-ceiling enforcement can be exercised without multi-gigabyte fixtures. */
class FakeDeclaredSizeProvider implements SourceProvider {
  public constructor(private readonly declaredByteSize: number) {}

  public async stage(locator: SourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "local") {
      throw new Error(`FakeDeclaredSizeProvider only supports "local" locators, got "${locator.kind}"`);
    }
    const content = await readFile(locator.path);
    const stagedPath = path.join(stageRoot, `${randomUUID()}${path.extname(locator.path)}`);
    await writeFile(stagedPath, content);

    return {
      locator,
      originalLocator: locator.path,
      canonicalLocator: locator.path,
      stagedPath,
      title: path.basename(locator.path),
      extension: path.extname(locator.path),
      mimeType: "text/markdown",
      byteSize: this.declaredByteSize,
      rawSha256: createHash("sha256").update(content).digest("hex"),
      providerItemId: null,
      repository: null,
      refOrCommit: null,
      gitObjectId: null,
      etag: null,
      lastModified: null,
      sourceDate: null,
    };
  }
}

function localPolicy(): ProviderPolicy {
  return { maxSourceBytes: MAX_SOURCE_BYTES, allowedHttpHosts: [], maxRedirects: 0, requestTimeoutMs: 30_000 };
}

/**
 * Wraps a real `LocalIngestProvider` so every `stage()` call after the first
 * replaces the freshly staged file with an empty directory before returning
 * -- simulating a redundant staged copy (genuine bytes, genuine hash) that
 * cannot be physically removed with a non-recursive `rm`, so reuse-cleanup
 * fail-closed handling can be exercised end-to-end.
 */
class DirectoryStagingAfterFirstCallProvider implements SourceProvider {
  private callCount = 0;
  private readonly inner: LocalIngestProvider;

  public constructor(policy: ProviderPolicy) {
    this.inner = new LocalIngestProvider(policy);
  }

  public async stage(locator: SourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "local") {
      throw new Error(`DirectoryStagingAfterFirstCallProvider only supports "local" locators, got "${locator.kind}"`);
    }
    const staged = await this.inner.stage(locator, stageRoot);
    this.callCount += 1;
    if (this.callCount === 1) {
      return staged;
    }
    await rm(staged.stagedPath, { force: true });
    await mkdir(staged.stagedPath, { recursive: true });
    return staged;
  }
}

/**
 * Wraps a real `LocalIngestProvider` so every `stage()` call replaces the
 * freshly staged file with an empty directory before returning. Fingerprinting
 * already completed against the real bytes by the time this substitution
 * happens, so `prepare()` still records a genuine `fingerprinted` event;
 * only a later attempt to physically delete `stagedPath` discovers it is
 * now a directory.
 */
class DirectoryStagingProvider implements SourceProvider {
  private readonly inner: LocalIngestProvider;

  public constructor(policy: ProviderPolicy) {
    this.inner = new LocalIngestProvider(policy);
  }

  public async stage(locator: SourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "local") {
      throw new Error(`DirectoryStagingProvider only supports "local" locators, got "${locator.kind}"`);
    }
    const staged = await this.inner.stage(locator, stageRoot);
    await rm(staged.stagedPath, { force: true });
    await mkdir(staged.stagedPath, { recursive: true });
    return staged;
  }
}

function validEnvelope(overrides: {
  sourceId: string;
  sourceVersionId: string;
  ingestId: string;
  originalLocator: string;
  markdownSha256: string;
}) {
  return {
    schema_version: "1.0",
    source_id: overrides.sourceId,
    source_version_id: overrides.sourceVersionId,
    ingest_id: overrides.ingestId,
    status: "converted",
    provider: {
      kind: "local",
      original_locator: overrides.originalLocator,
      canonical_locator: overrides.originalLocator,
      provider_item_id: null,
      repository: null,
      ref_or_commit: null,
      git_object_id: null,
      etag: null,
      last_modified: null,
    },
    source: {
      title: path.basename(overrides.originalLocator),
      mime_type: "text/markdown",
      extension: ".md",
      byte_size: 32,
      source_date: null,
      retrieved_at: "2026-07-27T10:00:00.000Z",
      raw_sha256: "a".repeat(64),
    },
    conversion: {
      copilot_product: "github-copilot",
      session_id: null,
      converted_at: "2026-07-27T10:01:00.000Z",
      markdown_sha256: overrides.markdownSha256,
      normalized_text_sha256: "c".repeat(64),
      near_duplicate_fingerprint: "simhash64:v1:0123456789abcdef",
      summary: "This document is converted evidence used to verify durable cleanup behavior.",
      warnings: [],
      uncertainties: [],
      staged_binary_deleted_at: null,
    },
    promotion: { candidate_domain_ids: [], candidate_knowledge_ids: [], promoted_knowledge_ids: [] },
  };
}

describe("ingest batch coordinator", () => {
  test("continues independent files and retains failed staged inputs", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-"));
    try {
      const good = path.join(root, "good.md");
      const bad = path.join(root, "bad.pdf");
      await writeFile(good, "# Good\n\nGoverned evidence.", "utf8");
      await writeFile(bad, "not-a-pdf", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);
      const result = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [
          { locator: { kind: "local", path: good } },
          { locator: { kind: "local", path: bad } },
        ],
      });

      expect(result.requests).toHaveLength(1);
      expect(result.failures).toHaveLength(1);
      // Bun 1.3.14's `node:fs/promises` compat shim resolves `access()` with
      // `null` rather than Node's documented `undefined`; `toBeFalsy()`
      // asserts the same thing the brief's literal test intends -- the
      // promise resolves (the file is genuinely accessible) rather than
      // rejecting -- without depending on that runtime-specific value.
      await expect(access(result.failures[0]!.retainedInputPath)).resolves.toBeFalsy();

      // Never deletes an upstream source, and never writes to `domains/`.
      await expect(access(good)).resolves.toBeFalsy();
      await expect(access(bad)).resolves.toBeFalsy();
      await expect(access(path.join(root, "domains"))).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("recognizes an exact prior ingestion idempotently across separate batches", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-reuse-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Repeated\n\nIdentical bytes every time.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const first = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:22222222-2222-4222-8222-222222222222",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      expect(first.requests).toHaveLength(1);
      expect(first.reused).toHaveLength(0);
      const request = first.requests[0]!;

      // Reuse only recognizes durable converted evidence, so drive the
      // first source version all the way to "converted" before the second
      // batch attempts to recognize it as an exact prior ingestion.
      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");
      await coordinator.markConversionDurable({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        stagedPath: request.stagedPath,
        snapshotPath,
        envelope: validEnvelope({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          originalLocator: filePath,
          markdownSha256,
        }),
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      const secondIngestId = "ingest:33333333-3333-4333-8333-333333333333";
      const second = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: secondIngestId,
        created_at: "2026-07-27T10:05:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      expect(second.requests).toHaveLength(0);
      expect(second.failures).toHaveLength(0);
      expect(second.reused).toHaveLength(1);
      expect(second.reused[0]!.sourceId).toBe(request.sourceId);
      expect(second.reused[0]!.sourceVersionId).toBe(request.sourceVersionId);

      // The redundant staged copy the second `prepare()` call created was
      // removed immediately after reuse was confirmed, so reruns never
      // orphan files in the staging root.
      const secondStagingRoot = path.join(root, "staging", "33333333-3333-4333-8333-333333333333");
      expect(await readdir(secondStagingRoot)).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("creates a new conversion request instead of reusing a match that is only fingerprinted, not durably converted", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-reuse-fingerprinted-only-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Repeated\n\nIdentical bytes every time.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const first = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:22222222-2222-4222-8222-222222222223",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      expect(first.requests).toHaveLength(1);
      // The first source version is left at "fingerprinted" -- never driven
      // to any durably converted status.

      const second = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:33333333-3333-4333-8333-333333333334",
        created_at: "2026-07-27T10:05:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });

      expect(second.reused).toHaveLength(0);
      expect(second.failures).toHaveLength(0);
      expect(second.requests).toHaveLength(1);
      expect(second.requests[0]!.sourceId).not.toBe(first.requests[0]!.sourceId);

      // Both staged copies still exist -- nothing was reused or cleaned up.
      await expect(access(first.requests[0]!.stagedPath)).resolves.toBeFalsy();
      await expect(access(second.requests[0]!.stagedPath)).resolves.toBeFalsy();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("fails closed and durably records the failure when a redundant reuse copy cannot be removed", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-reuse-cleanup-fails-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Repeated\n\nIdentical bytes every time.", "utf8");
      const registryPath = path.join(root, "registry.jsonl");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const providers: ProviderRegistry = new Map([
        ["local", new DirectoryStagingAfterFirstCallProvider(localPolicy())],
      ]);
      const coordinator = new IngestBatchCoordinator(root, registry, providers);

      const first = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:22222222-2222-4222-8222-222222222224",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = first.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");
      await coordinator.markConversionDurable({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        stagedPath: request.stagedPath,
        snapshotPath,
        envelope: validEnvelope({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          originalLocator: filePath,
          markdownSha256,
        }),
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      const second = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:33333333-3333-4333-8333-333333333335",
        created_at: "2026-07-27T10:05:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });

      expect(second.reused).toHaveLength(0);
      expect(second.requests).toHaveLength(0);
      expect(second.failures).toHaveLength(1);
      expect(second.failures[0]!.message).toMatch(/could not be removed/);

      // The retained path is the coordinator's own redundant staged copy
      // (now a directory the fake provider substituted), never the
      // upstream source.
      const retainedPath = second.failures[0]!.retainedInputPath;
      expect(retainedPath).not.toBe(filePath);
      await expect(access(retainedPath)).resolves.toBeFalsy();
      await expect(access(filePath)).resolves.toBeFalsy();

      const reopened = await JsonlIngestRegistry.open(registryPath);
      const cleanupFailureEvent = reopened
        .allEvents()
        .find(
          (event) =>
            event.to_status === "failed" &&
            typeof event.detail.reason === "string" &&
            event.detail.reason.includes("could not be removed"),
        );
      expect(cleanupFailureEvent).toBeDefined();
      expect(cleanupFailureEvent!.detail.staged_path).toBe(retainedPath);
      expect(cleanupFailureEvent!.from_status).toBe("discovered");
      expect(
        reopened.eventsForSource(cleanupFailureEvent!.source_id).map((event) => event.to_status),
      ).toEqual(["discovered", "failed"]);

      // The originally converted source version's own history is untouched.
      expect(reopened.eventsForSource(request.sourceId).map((event) => event.to_status)).toEqual([
        "discovered",
        "fingerprinted",
        "converting",
        "converted",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects an oversized staged source at the coordinator level, independent of provider enforcement", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-oversized-"));
    try {
      const filePath = path.join(root, "big.md");
      await writeFile(filePath, "# Oversized\n\nSmall real bytes, large declared size.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const providers: ProviderRegistry = new Map([["local", new FakeDeclaredSizeProvider(MAX_SOURCE_BYTES + 1)]]);
      const coordinator = new IngestBatchCoordinator(root, registry, providers);

      const result = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:44444444-4444-4444-8444-444444444445",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });

      expect(result.requests).toHaveLength(0);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]!.message).toMatch(/exceeds maximum size/i);
      expect(registry.allEvents()).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("enforces the total staged-byte ceiling by counting every completed staged copy before reuse logic runs", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-cap-"));
    try {
      const sourceCount = 9;
      const sourcePaths: string[] = [];
      for (let index = 0; index < sourceCount; index += 1) {
        const filePath = path.join(root, `source-${index}.md`);
        await writeFile(filePath, `# Source ${index}\n\nSmall real bytes.`, "utf8");
        sourcePaths.push(filePath);
      }

      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      // Every source reports byteSize exactly at the per-source cap.
      // 8 * MAX_SOURCE_BYTES = 2_097_152_000 (< MAX_BATCH_BYTES); the 9th
      // pushes the running cumulative total to 2_359_296_000 (> the cap),
      // even though its own declared size is not over the per-source limit.
      const providers: ProviderRegistry = new Map([["local", new FakeDeclaredSizeProvider(MAX_SOURCE_BYTES)]]);
      const coordinator = new IngestBatchCoordinator(root, registry, providers);

      const result = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:44444444-4444-4444-8444-444444444444",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: sourcePaths.map((filePath) => ({ locator: { kind: "local" as const, path: filePath } })),
      });

      expect(result.requests).toHaveLength(8);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]!.message).toMatch(/maximum allowed total/);
      // The rejected source's bytes were genuinely staged; they are retained
      // (not deleted) and the failure evidence points at the real file.
      await expect(access(result.failures[0]!.retainedInputPath)).resolves.toBeFalsy();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects a transition whose claimed fromStatus has no matching registry history", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-missing-history-"));
    try {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      await expect(
        coordinator.markConverting({
          sourceId: "source:55555555-5555-4555-8555-555555555555",
          sourceVersionId: "source-version:66666666-6666-4666-8666-666666666666",
          ingestId: "ingest:77777777-7777-4777-8777-777777777777",
          fromStatus: "promoted",
        }),
      ).rejects.toThrow(/does not match the claimed prior status/);

      expect(registry.allEvents()).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects an illegal transition even when the claimed fromStatus matches real registry history", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-illegal-real-history-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Doc\n\nReal bytes.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:88888888-8888-4888-8888-888888888880",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");
      await coordinator.markConversionDurable({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        stagedPath: request.stagedPath,
        snapshotPath,
        envelope: validEnvelope({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          originalLocator: filePath,
          markdownSha256,
        }),
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      const eventCountBefore = registry.eventsForSource(request.sourceId).length;

      // The registry history genuinely shows "converted" as the actual
      // latest status, so the claimed fromStatus matches reality -- but
      // "converted" -> "converting" is not a legal transition regardless.
      await expect(
        coordinator.markConverting({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "converted",
        }),
      ).rejects.toThrow(/not permitted/);

      expect(registry.eventsForSource(request.sourceId)).toHaveLength(eventCountBefore);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects a stale or replayed transition after the status has already legally advanced", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-stale-replay-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Doc\n\nReal bytes.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:88888888-8888-4888-8888-888888888881",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      // Replaying the exact same call after "converting" already happened
      // must be rejected: the actual latest status is now "converting",
      // not "fingerprinted".
      await expect(
        coordinator.markConverting({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "fingerprinted",
        }),
      ).rejects.toThrow(/does not match the claimed prior status/);

      expect(
        registry.eventsForSource(request.sourceId).filter((event) => event.to_status === "converting"),
      ).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects a transition claimed against the wrong source version", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-wrong-version-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Doc\n\nReal bytes.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:88888888-8888-4888-8888-888888888882",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = prepared.requests[0]!;

      await expect(
        coordinator.markConverting({
          sourceId: request.sourceId,
          sourceVersionId: "source-version:00000000-0000-4000-8000-000000000001",
          ingestId: request.ingestId,
          fromStatus: "fingerprinted",
        }),
      ).rejects.toThrow(/does not match the claimed prior status/);

      expect(registry.eventsForSource(request.sourceId).map((event) => event.to_status)).toEqual([
        "discovered",
        "fingerprinted",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markConverting and markFailed append legal durable transitions across real registry history", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-legal-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Doc\n\nReal bytes.", "utf8");
      const registryPath = path.join(root, "registry.jsonl");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = prepared.requests[0]!;

      const convertingEvent = await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      expect(convertingEvent.to_status).toBe("converting");

      const failedEvent = await coordinator.markFailed({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        reason: "conversion crashed",
      });
      expect(failedEvent.to_status).toBe("failed");

      // Durable across a fresh read of the same file (not just in-memory).
      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.eventsForSource(request.sourceId).map((event) => event.to_status)).toEqual([
        "discovered",
        "fingerprinted",
        "converting",
        "failed",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markPromotionProposed records a promotion-proposed event from converted and rejects an illegal fromStatus (needs-review's widened path is covered by the isLegalTransition unit test below)", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-promotion-proposed-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Doc\n\nReal bytes.", "utf8");
      const registryPath = path.join(root, "registry.jsonl");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");
      await coordinator.markConversionDurable({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        stagedPath: request.stagedPath,
        snapshotPath,
        envelope: validEnvelope({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          originalLocator: filePath,
          markdownSha256,
        }),
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      const proposed = await coordinator.markPromotionProposed({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converted",
      });
      expect(proposed.to_status).toBe("promotion-proposed");

      // Retrying against a stale/illegal fromStatus (the source version has
      // already moved past "converting") must be refused, not silently
      // duplicated.
      await expect(
        coordinator.markPromotionProposed({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "converting",
        }),
      ).rejects.toThrow(/Illegal transition|does not match/);

      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.eventsForSource(request.sourceId).map((event) => event.to_status)).toEqual([
        "discovered",
        "fingerprinted",
        "converting",
        "converted",
        "promotion-proposed",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });


  test("isLegalTransition is an exported pure function reporting the same legality assertLegalTransition enforces", () => {
    expect(isLegalTransition(null, "discovered")).toBe(true);
    expect(isLegalTransition(null, "fingerprinted")).toBe(false);
    expect(isLegalTransition("discovered", "fingerprinted")).toBe(true);
    expect(isLegalTransition("discovered", "converting")).toBe(false);
    expect(isLegalTransition("converting", "converting")).toBe(false);
    expect(isLegalTransition("needs-review", "promotion-proposed")).toBe(true);
    expect(isLegalTransition("promoted", "converting")).toBe(false);
  });

  test("fingerprinted and converting cannot transition directly to discarded (Defect E non-regression: active/staged-but-not-yet-terminal conversion state is intentionally not cleanable)", () => {
    // Per the approved lifecycle design, only a source version that has
    // already reached a terminal or paused outcome -- converted,
    // needs-review, failed, deferred, or promotion-proposed -- may be
    // discarded. A merely staged ("fingerprinted") or actively converting
    // ("converting") source version must not be discardable, because doing
    // so could silently delete staged bytes a conversion is still reading
    // or racing to write. This must never be silently widened.
    expect(isLegalTransition("fingerprinted", "discarded")).toBe(false);
    expect(isLegalTransition("converting", "discarded")).toBe(false);

    // The terminal/paused statuses this guards against accidentally
    // narrowing remain legally discardable.
    expect(isLegalTransition("converted", "discarded")).toBe(true);
    expect(isLegalTransition("needs-review", "discarded")).toBe(true);
    expect(isLegalTransition("failed", "discarded")).toBe(true);
    expect(isLegalTransition("deferred", "discarded")).toBe(true);
    expect(isLegalTransition("promotion-proposed", "discarded")).toBe(true);
  });



  test("markConversionDurable durably records conversion and deletes only the owned staged binary", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-durable-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nOriginal content.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");

      const event = await coordinator.markConversionDurable({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        stagedPath: request.stagedPath,
        snapshotPath,
        envelope: validEnvelope({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          originalLocator: inputPath,
          markdownSha256,
        }),
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      expect(event.to_status).toBe("converted");
      await expect(access(request.stagedPath)).rejects.toThrow();

      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.eventsForSource(request.sourceId).at(-1)?.to_status).toBe("converted");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markConversionDurable refuses to delete when the snapshot hash does not match the envelope", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-hash-mismatch-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nOriginal content.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, "# Converted\n\nWrong body.", "utf8");

      await expect(
        coordinator.markConversionDurable({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "converting",
          stagedPath: request.stagedPath,
          snapshotPath,
          envelope: validEnvelope({
            sourceId: request.sourceId,
            sourceVersionId: request.sourceVersionId,
            ingestId: request.ingestId,
            originalLocator: inputPath,
            markdownSha256: "b".repeat(64), // deliberately does not match snapshotPath's real hash
          }),
          conversionReport: { sourceVersionIds: [request.sourceVersionId] },
        }),
      ).rejects.toThrow(/markdown_sha256/);

      // The staged binary is retained, and no "converted" event was appended.
      await expect(access(request.stagedPath)).resolves.toBeFalsy();
      expect(registry.eventsForSource(request.sourceId).some((event) => event.to_status === "converted")).toBe(
        false,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markConversionDurable refuses to delete when the conversion report omits the source version", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-report-mismatch-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nOriginal content.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");

      await expect(
        coordinator.markConversionDurable({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "converting",
          stagedPath: request.stagedPath,
          snapshotPath,
          envelope: validEnvelope({
            sourceId: request.sourceId,
            sourceVersionId: request.sourceVersionId,
            ingestId: request.ingestId,
            originalLocator: inputPath,
            markdownSha256,
          }),
          conversionReport: { sourceVersionIds: [] }, // does not account for this source version
        }),
      ).rejects.toThrow(/Conversion report does not account/);

      await expect(access(request.stagedPath)).resolves.toBeFalsy();
      expect(registry.eventsForSource(request.sourceId).some((event) => event.to_status === "converted")).toBe(
        false,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markConversionDurable refuses to delete another in-bound source's staged file", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-cross-source-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPathA = path.join(root, "a.md");
      const inputPathB = path.join(root, "b.md");
      await writeFile(inputPathA, "# Source A\n\nContent A.", "utf8");
      await writeFile(inputPathB, "# Source B\n\nContent B.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:12121212-1212-4212-8212-121212121212",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [
          { locator: { kind: "local", path: inputPathA } },
          { locator: { kind: "local", path: inputPathB } },
        ],
      });
      expect(prepared.requests).toHaveLength(2);
      // `prepare()` processes `batch.sources` sequentially and pushes onto
      // `requests` in order when nothing fails or is reused, so index 0
      // corresponds to inputPathA and index 1 to inputPathB.
      const requestA = prepared.requests[0]!;
      const requestB = prepared.requests[1]!;

      await coordinator.markConverting({
        sourceId: requestA.sourceId,
        sourceVersionId: requestA.sourceVersionId,
        ingestId: requestA.ingestId,
        fromStatus: "fingerprinted",
      });

      const snapshotContent = "# Converted\n\nMarkdown body.";
      const snapshotPath = path.join(root, "snapshot.md");
      await writeFile(snapshotPath, snapshotContent, "utf8");
      const markdownSha256 = createHash("sha256").update(snapshotContent, "utf8").digest("hex");

      await expect(
        coordinator.markConversionDurable({
          sourceId: requestA.sourceId,
          sourceVersionId: requestA.sourceVersionId,
          ingestId: requestA.ingestId,
          fromStatus: "converting",
          stagedPath: requestB.stagedPath, // another in-bound source's file
          snapshotPath,
          envelope: validEnvelope({
            sourceId: requestA.sourceId,
            sourceVersionId: requestA.sourceVersionId,
            ingestId: requestA.ingestId,
            originalLocator: inputPathA,
            markdownSha256,
          }),
          conversionReport: { sourceVersionIds: [requestA.sourceVersionId] },
        }),
      ).rejects.toThrow(/does not match the canonical staged_path/);

      // Both staged files survive, and no "converted" event was appended for A.
      await expect(access(requestA.stagedPath)).resolves.toBeFalsy();
      await expect(access(requestB.stagedPath)).resolves.toBeFalsy();
      expect(
        registry.eventsForSource(requestA.sourceId).some((event) => event.to_status === "converted"),
      ).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("discardStagedSource refuses to delete an unrecorded in-bound file", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-unrecorded-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nContent.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:13131313-1313-4313-8313-131313131313",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      await coordinator.markFailed({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        reason: "conversion crashed",
      });

      // A file placed directly in the same staging subdirectory, never
      // recorded in the registry under any sourceId.
      const unrecordedPath = path.join(path.dirname(request.stagedPath), "unrecorded.md");
      await writeFile(unrecordedPath, "# Unrecorded\n\nNever staged through the coordinator.", "utf8");

      await expect(
        coordinator.discardStagedSource({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "failed",
          stagedPath: unrecordedPath,
          reason: "attempted cross-file discard",
        }),
      ).rejects.toThrow(/does not match the canonical staged_path/);

      await expect(access(unrecordedPath)).resolves.toBeFalsy();
      await expect(access(request.stagedPath)).resolves.toBeFalsy();
      expect(
        registry.eventsForSource(request.sourceId).some((event) => event.to_status === "discarded"),
      ).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("discardStagedSource refuses to remove a path outside the managed staging root and appends no event", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-escape-"));
    try {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);
      const outsidePath = path.join(root, "not-staged.txt");
      await writeFile(outsidePath, "must survive", "utf8");

      await expect(
        coordinator.discardStagedSource({
          sourceId: "source:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          sourceVersionId: "source-version:ffffffff-ffff-4fff-8fff-ffffffffffff",
          ingestId: "ingest:11111111-2222-4333-8444-555555555555",
          fromStatus: "converted",
          stagedPath: outsidePath,
          reason: "attempted escape",
        }),
      ).rejects.toThrow(/staging root/);

      expect(registry.allEvents()).toHaveLength(0);
      await expect(access(outsidePath)).resolves.toBeFalsy();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("discardStagedSource records discarded durably before removing the owned staged file", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-discard-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nDiscard me.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:66666666-7777-4888-8999-aaaaaaaaaaaa",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      // "discarded" is only a legal successor of a handful of statuses (not
      // "fingerprinted" itself), so drive the source through a real prior
      // failure before discarding it.
      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      await coordinator.markFailed({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        reason: "conversion crashed",
      });

      const event = await coordinator.discardStagedSource({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "failed",
        stagedPath: request.stagedPath,
        reason: "superseded by a corrected upload",
      });

      expect(event.to_status).toBe("discarded");
      await expect(access(request.stagedPath)).rejects.toThrow();

      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.eventsForSource(request.sourceId).at(-1)?.to_status).toBe("discarded");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("preserves append-before-delete ordering when the physical delete fails, and rejects a naive retry", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-append-before-delete-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nUndeletable once staged.", "utf8");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const providers: ProviderRegistry = new Map([["local", new DirectoryStagingProvider(localPolicy())]]);
      const coordinator = new IngestBatchCoordinator(root, registry, providers);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:14141414-1414-4414-8414-141414141414",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });
      await coordinator.markFailed({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "converting",
        reason: "conversion attempt failed",
      });

      // The physical delete fails because the fake provider substituted a
      // directory at `stagedPath` after fingerprinting completed against
      // the real bytes. "discarded" is a legal successor of "failed", so
      // this exercises the actual append-then-delete ordering rather than
      // rejecting earlier at the legal-transition check.
      await expect(
        coordinator.discardStagedSource({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "failed",
          stagedPath: request.stagedPath,
          reason: "attempting to discard",
        }),
      ).rejects.toThrow();

      // The "discarded" event was durably appended BEFORE the failed delete.
      const afterFirstAttempt = await JsonlIngestRegistry.open(registryPath);
      expect(afterFirstAttempt.eventsForSource(request.sourceId).map((event) => event.to_status)).toEqual([
        "discovered",
        "fingerprinted",
        "converting",
        "failed",
        "discarded",
      ]);

      // A naive retry using the same now-stale claimed fromStatus must be
      // rejected by the registry-history check -- it must not append a
      // duplicate or contradictory event.
      await expect(
        coordinator.discardStagedSource({
          sourceId: request.sourceId,
          sourceVersionId: request.sourceVersionId,
          ingestId: request.ingestId,
          fromStatus: "failed",
          stagedPath: request.stagedPath,
          reason: "retrying the same stale claim",
        }),
      ).rejects.toThrow(/does not match the claimed prior status/);

      const afterRetry = await JsonlIngestRegistry.open(registryPath);
      expect(
        afterRetry.eventsForSource(request.sourceId).filter((event) => event.to_status === "discarded"),
      ).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("envelopePathFor keys snapshots by both source id and source version id, never by source id alone", async () => {
    // I1/M4 regression: a source id can be shared across multiple source
    // versions of the same underlying document. If the envelope path were
    // keyed by source id alone, a newer version's durable snapshot/envelope
    // would silently collide with -- and could overwrite -- an older
    // version's already-durable evidence. `envelopePathFor` must accept and
    // incorporate the exact source version id too, producing distinct paths
    // for distinct versions of the same source.
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-envelope-path-"));
    try {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const sourceId = "source:11111111-1111-4111-8111-111111111111";
      const versionA = "source-version:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const versionB = "source-version:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

      const withEnvelopePathFor = coordinator as unknown as {
        envelopePathFor(sourceId: string, sourceVersionId: string): string;
      };
      const pathForVersionA = withEnvelopePathFor.envelopePathFor(sourceId, versionA);
      const pathForVersionB = withEnvelopePathFor.envelopePathFor(sourceId, versionB);

      expect(pathForVersionA).not.toBe(pathForVersionB);
      const idSuffix = (prefixedId: string): string => prefixedId.slice(prefixedId.indexOf(":") + 1);
      expect(pathForVersionA).toBe(
        path.join(root, "ingest", "snapshots", idSuffix(sourceId), idSuffix(versionA), "envelope.json"),
      );
      expect(pathForVersionB).toBe(
        path.join(root, "ingest", "snapshots", idSuffix(sourceId), idSuffix(versionB), "envelope.json"),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("prepare() durably writes an immutable per-source-version request JSON before completing the aggregate manifest, for every newly fingerprinted source", async () => {
    // Task-N review finding #1: finalize/cleanup/validate must be able to
    // recover a source version's ConversionRequest from durable per-version
    // evidence alone, even if the aggregate manifest.yaml is later replaced,
    // corrupted, or lost to a crash. `prepare()` itself must write this
    // evidence -- not merely a separate CLI step that runs after prepare()
    // returns -- so it exists even if the process dies immediately after
    // `prepare()` resolves and before any later step runs.
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-request-evidence-"));
    try {
      const filePath = path.join(root, "doc.md");
      await writeFile(filePath, "# Durable request evidence\n\nMust survive independently of manifest.yaml.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const ingestId = "ingest:33333333-3333-4333-8333-333333333333";
      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: ingestId,
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      expect(prepared.requests).toHaveLength(1);
      const request = prepared.requests[0]!;

      const idSuffix = (prefixedId: string): string => prefixedId.slice(prefixedId.indexOf(":") + 1);
      const requestJsonPath = path.join(
        root,
        "ingest",
        "batches",
        idSuffix(ingestId),
        "requests",
        `${idSuffix(request.sourceVersionId)}.json`,
      );

      const requestDocument = JSON.parse(await readFile(requestJsonPath, "utf8"));
      expect(requestDocument.ingest_id).toBe(ingestId);
      expect(requestDocument.source_id).toBe(request.sourceId);
      expect(requestDocument.source_version_id).toBe(request.sourceVersionId);
      expect(requestDocument.staged_path).toBe(request.stagedPath);
      expect(typeof requestDocument.output.markdown_path).toBe("string");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("merges rather than replaces aggregate manifest entries across repeated prepare() calls sharing the same ingest_id", async () => {
    // Task-N review finding #1: a second `ingest-prepare` invocation for the
    // same ingest_id (for example staging additional sources into an
    // in-progress batch) must never cause earlier, still-durable
    // `fingerprinted` source versions to disappear from the aggregate
    // manifest -- they remain in the append-only registry but would
    // otherwise become unrecoverable by manifest-only lookups.
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-manifest-merge-"));
    try {
      const fileA = path.join(root, "a.md");
      const fileB = path.join(root, "b.md");
      await writeFile(fileA, "# Source A\n\nFirst prepare() call.", "utf8");
      await writeFile(fileB, "# Source B\n\nSecond prepare() call, same ingest_id.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const ingestId = "ingest:44444444-4444-4444-8444-444444444444";
      const firstPrepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: ingestId,
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: fileA } }],
      });
      expect(firstPrepared.requests).toHaveLength(1);
      const requestA = firstPrepared.requests[0]!;

      const secondPrepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: ingestId,
        created_at: "2026-07-27T10:05:00.000Z",
        sources: [{ locator: { kind: "local", path: fileB } }],
      });
      expect(secondPrepared.requests).toHaveLength(1);
      const requestB = secondPrepared.requests[0]!;

      const idSuffix = (prefixedId: string): string => prefixedId.slice(prefixedId.indexOf(":") + 1);
      const manifestPath = path.join(root, "ingest", "batches", idSuffix(ingestId), "manifest.yaml");
      const manifest = parseYaml(await readFile(manifestPath, "utf8")) as {
        requests: Array<{ source_version_id: string }>;
      };

      const manifestVersionIds = manifest.requests.map((entry) => entry.source_version_id);
      expect(manifestVersionIds).toContain(requestA.sourceVersionId);
      expect(manifestVersionIds).toContain(requestB.sourceVersionId);
      expect(manifest.requests).toHaveLength(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("verifyConvertingToConvertedIsLegal", () => {
  // I1 regression: `markConversionDurable` previously only re-verified
  // lifecycle legality as its very last internal step (inside
  // `appendTransition`), well after a caller such as
  // `finalizeConversionSubmission` had already written a durable snapshot,
  // envelope, and report row. `verifyConvertingToConvertedIsLegal` is a new
  // public, read-only preflight that callers must invoke *before* any
  // durable write, so an illegal-lifecycle call can be rejected with zero
  // side effects.
  //
  // NOTE for RED evidence: before the fix lands, `verifyConvertingToConvertedIsLegal`
  // does not exist on `IngestBatchCoordinator`, so every call below throws a
  // `TypeError: ... is not a function`. The first test (legal case, expects
  // no throw) fails for the intended reason. The second and third tests
  // (expect `toThrow(/converting/)`) still fail pre-fix, but for the "wrong
  // reason" -- the TypeError's message does not match `/converting/` -- which
  // is still genuine RED (the assertions do not pass against pristine code).

  test("does not throw when the exact source version's actual latest status is converting", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-verify-legal-ok-"));
    try {
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nOriginal content.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;
      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus: "fingerprinted",
      });

      expect(() =>
        (coordinator as unknown as { verifyConvertingToConvertedIsLegal(input: { sourceId: string; sourceVersionId: string }): void }).verifyConvertingToConvertedIsLegal(
          { sourceId: request.sourceId, sourceVersionId: request.sourceVersionId },
        ),
      ).not.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("throws mentioning converting when the exact source version's actual latest status is only fingerprinted", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-verify-legal-fingerprinted-"));
    try {
      const inputPath = path.join(root, "input.md");
      await writeFile(inputPath, "# Source\n\nOriginal content.", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:ffffffff-ffff-4fff-8fff-ffffffffffff",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [{ locator: { kind: "local", path: inputPath } }],
      });
      const request = prepared.requests[0]!;
      // Deliberately does NOT call markConverting: the source version's
      // actual latest recorded status is still "fingerprinted".

      expect(() =>
        (coordinator as unknown as { verifyConvertingToConvertedIsLegal(input: { sourceId: string; sourceVersionId: string }): void }).verifyConvertingToConvertedIsLegal(
          { sourceId: request.sourceId, sourceVersionId: request.sourceVersionId },
        ),
      ).toThrow(/converting/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("throws mentioning converting when the source id and source version id have no recorded registry history at all", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-verify-legal-unrecorded-"));
    try {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      expect(() =>
        (coordinator as unknown as { verifyConvertingToConvertedIsLegal(input: { sourceId: string; sourceVersionId: string }): void }).verifyConvertingToConvertedIsLegal(
          {
            sourceId: "source:99999999-9999-4999-8999-999999999999",
            sourceVersionId: "source-version:88888888-8888-4888-8888-888888888888",
          },
        ),
      ).toThrow(/converting/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
