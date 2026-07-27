import { mkdir, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "bun:test";

import { JsonlIngestRegistry, jsonlIngestRegistryIo } from "../src/ingest/registry.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function makeScratchDir(prefix: string): Promise<string> {
  const dir = path.join(packageRoot, ".test-artifacts", `${prefix}-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

describe("JSONL ingest registry", () => {
  test("persists events and finds exact source hashes after reopen", async () => {
    const root = await makeScratchDir("ingest-registry");
    try {
      const registryPath = path.join(root, "sources.jsonl");
      const first = await JsonlIngestRegistry.open(registryPath);
      await first.append({
        schema_version: "1.0",
        event_id: "event:11111111-1111-4111-8111-111111111111",
        recorded_at: "2026-07-27T10:00:00.000Z",
        source_id: "source:22222222-2222-4222-8222-222222222222",
        source_version_id: "source-version:33333333-3333-4333-8333-333333333333",
        ingest_id: "ingest:44444444-4444-4444-8444-444444444444",
        from_status: null,
        to_status: "fingerprinted",
        detail: {
          canonical_locator: "C:\\wiki\\policy.pdf",
          raw_sha256: "a".repeat(64),
        },
      });

      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.findExact("C:\\wiki\\policy.pdf", "a".repeat(64))?.source_id).toBe(
        "source:22222222-2222-4222-8222-222222222222",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("indexes appended events by source and keeps insertion order", async () => {
    const root = await makeScratchDir("ingest-registry-indexes");
    try {
      const registryPath = path.join(root, "sources.jsonl");
      const registry = await JsonlIngestRegistry.open(registryPath);
      const sourceId = "source:55555555-5555-4555-8555-555555555555";

      await registry.append({
        schema_version: "1.0",
        event_id: "event:66666666-6666-4666-8666-666666666666",
        recorded_at: "2026-07-27T11:00:00.000Z",
        source_id: sourceId,
        source_version_id: "source-version:77777777-7777-4777-8777-777777777777",
        ingest_id: "ingest:88888888-8888-4888-8888-888888888888",
        from_status: "discovered",
        to_status: "fingerprinted",
        detail: {
          canonical_locator: "C:\\wiki\\one.pdf",
          raw_sha256: "b".repeat(64),
        },
      });

      await registry.append({
        schema_version: "1.0",
        event_id: "event:99999999-9999-4999-8999-999999999999",
        recorded_at: "2026-07-27T12:00:00.000Z",
        source_id: sourceId,
        source_version_id: "source-version:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ingest_id: "ingest:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        from_status: "fingerprinted",
        to_status: "already-ingested",
        detail: {
          canonical_locator: "C:\\wiki\\two.pdf",
          raw_sha256: "c".repeat(64),
        },
      });

      expect(registry.eventsForSource(sourceId)).toHaveLength(2);
      expect(registry.allEvents()).toHaveLength(2);
      expect(registry.allEvents()[0]?.event_id).toBe("event:66666666-6666-4666-8666-666666666666");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("does not update in-memory state when close fails", async () => {
    const root = await makeScratchDir("ingest-registry-close-failure");
    const registryPath = path.join(root, "sources.jsonl");
    const registry = await JsonlIngestRegistry.open(registryPath);
    const originalOpenAppend = jsonlIngestRegistryIo.openAppend;

    jsonlIngestRegistryIo.openAppend = async () => ({
      write: async () => {},
      sync: async () => {},
      close: async () => {
        throw new Error("close failed");
      },
    });

    try {
      await expect(
        registry.append({
          schema_version: "1.0",
          event_id: "event:cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          recorded_at: "2026-07-27T13:00:00.000Z",
          source_id: "source:dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          source_version_id: "source-version:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          ingest_id: "ingest:ffffffff-ffff-4fff-8fff-ffffffffffff",
          from_status: null,
          to_status: "failed",
          detail: {
            canonical_locator: "C:\\wiki\\broken.pdf",
            raw_sha256: "d".repeat(64),
          },
        }),
      ).rejects.toThrow("close failed");
      expect(registry.allEvents()).toHaveLength(0);
    } finally {
      jsonlIngestRegistryIo.openAppend = originalOpenAppend;
      await rm(root, { recursive: true, force: true });
    }
  });
});
