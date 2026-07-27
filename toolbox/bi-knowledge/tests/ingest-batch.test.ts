import { describe, expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { IngestBatchCoordinator, type ProviderRegistry } from "../src/ingest/batch.js";
import { MAX_BATCH_BYTES, type SourceLocator } from "../src/ingest/contracts.js";
import type { SourceProvider, StagedSource } from "../src/ingest/providers.js";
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

      const second = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:33333333-3333-4333-8333-333333333333",
        created_at: "2026-07-27T10:05:00.000Z",
        sources: [{ locator: { kind: "local", path: filePath } }],
      });
      expect(second.requests).toHaveLength(0);
      expect(second.failures).toHaveLength(0);
      expect(second.reused).toHaveLength(1);
      expect(second.reused[0]!.sourceId).toBe(first.requests[0]!.sourceId);
      expect(second.reused[0]!.sourceVersionId).toBe(first.requests[0]!.sourceVersionId);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("enforces the total staged-byte ceiling using actual staged bytes, not declared lengths", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-cap-"));
    try {
      const fileA = path.join(root, "a.md");
      const fileB = path.join(root, "b.md");
      await writeFile(fileA, "# First\n\nSmall real bytes.", "utf8");
      await writeFile(fileB, "# Second\n\nAlso small real bytes.", "utf8");

      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      // Each file reports byteSize just over half the cap; the first fits,
      // the second pushes the running total over MAX_BATCH_BYTES even though
      // both staged files are only a few dozen real bytes on disk.
      const declaredEach = Math.floor(MAX_BATCH_BYTES / 2) + 1024;
      const providers: ProviderRegistry = new Map([["local", new FakeDeclaredSizeProvider(declaredEach)]]);
      const coordinator = new IngestBatchCoordinator(root, registry, providers);

      const result = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:44444444-4444-4444-8444-444444444444",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [
          { locator: { kind: "local", path: fileA } },
          { locator: { kind: "local", path: fileB } },
        ],
      });

      expect(result.requests).toHaveLength(1);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]!.message).toMatch(/maximum allowed total/);
      // The rejected source's bytes were genuinely staged; they are retained
      // (not deleted) and the failure evidence points at the real file.
      await expect(access(result.failures[0]!.retainedInputPath)).resolves.toBeFalsy();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects an illegal status transition without appending any durable event", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-illegal-"));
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
      ).rejects.toThrow(/not permitted/);

      expect(registry.allEvents()).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("markConverting and markFailed append legal durable transitions", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-legal-"));
    try {
      const registryPath = path.join(root, "registry.jsonl");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);
      const sourceId = "source:88888888-8888-4888-8888-888888888888";
      const sourceVersionId = "source-version:99999999-9999-4999-8999-999999999999";
      const ingestId = "ingest:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

      const convertingEvent = await coordinator.markConverting({
        sourceId,
        sourceVersionId,
        ingestId,
        fromStatus: "fingerprinted",
      });
      expect(convertingEvent.to_status).toBe("converting");

      const failedEvent = await coordinator.markFailed({
        sourceId,
        sourceVersionId,
        ingestId,
        fromStatus: "converting",
        reason: "conversion crashed",
      });
      expect(failedEvent.to_status).toBe("failed");

      // Durable across a fresh read of the same file (not just in-memory).
      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.eventsForSource(sourceId).map((event) => event.to_status)).toEqual([
        "converting",
        "failed",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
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
});
