import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { generateSoakCorpus, runIngestSoak } from "../src/ingest/soak.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";
import type { RegistryEvent } from "../src/ingest/contracts.js";

describe("ingest soak runner", () => {
  test("accounts for every source across resumable batches", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-soak-"));
    try {
      const corpus = await generateSoakCorpus(root, {
        files: 40,
        bytes: 8 * 1024 * 1024,
        images: 8,
        exactDuplicates: 4,
        nearDuplicates: 4,
      });
      const report = await runIngestSoak(corpus, {
        batchSize: 20,
        interruptAfterSources: 17,
        resume: true,
      });
      expect(report.accountedSources).toBe(40);
      expect(report.duplicateRegistryRecords).toBe(0);
      expect(report.resumed).toBe(true);
      expect(report.exactDuplicateGate.expected).toBe(4);
      expect(report.exactDuplicateGate.passed).toBe(true);
      expect(report.nearDuplicateGate.expected).toBe(4);
      expect(report.nearDuplicateGate.passed).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("duplicate-recall gates fail (not vacuously pass) when zero pairs were seeded (rf3)", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-soak-zero-denominator-"));
    try {
      const corpus = await generateSoakCorpus(root, {
        files: 5,
        bytes: 512 * 1024,
        images: 0,
        exactDuplicates: 0,
        nearDuplicates: 0,
      });
      const report = await runIngestSoak(corpus, { batchSize: 5 });

      // Zero seeded pairs means the gate measured nothing -- it must never
      // be reported as a (vacuous) pass.
      expect(report.exactDuplicateGate.expected).toBe(0);
      expect(report.exactDuplicateGate.passed).toBe(false);
      expect(report.nearDuplicateGate.expected).toBe(0);
      expect(report.nearDuplicateGate.passed).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a seeded duplicate pair whose second member was never finalized counts as a miss, not an exclusion from the denominator (rf3)", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-soak-unfinalized-pair-"));
    try {
      // 1 unique file + 1 exact-duplicate pair (2 files) = 3 total. Corpus
      // order is unique file(s) first, then exact-duplicate pair members.
      const corpus = await generateSoakCorpus(root, {
        files: 3,
        bytes: 256 * 1024,
        images: 0,
        exactDuplicates: 1,
        nearDuplicates: 0,
      });

      // Interrupt after exactly 2 sources are finalized (the unique file and
      // the pair's first member) and never resume -- the pair's second
      // member is left permanently un-finalized (still just fingerprinted).
      const report = await runIngestSoak(corpus, {
        batchSize: 3,
        interruptAfterSources: 2,
      });

      expect(report.resumed).toBe(false);
      expect(report.convertedSources).toBe(2);

      // The pair was genuinely seeded -- it must still count toward
      // `expected` even though one member never finalized -- and it must
      // count as an outright miss (`observed` stays 0), not be silently
      // excluded from the denominator (which would inflate recall).
      expect(report.exactDuplicateGate.expected).toBe(1);
      expect(report.exactDuplicateGate.observed).toBe(0);
      expect(report.exactDuplicateGate.recallRatio).toBe(0);
      expect(report.exactDuplicateGate.passed).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("duplicateRegistryRecords counts actual duplicate fingerprint registry rows, not merely valid prepared.reused entries (rf4)", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-soak-duplicate-rows-"));
    try {
      const corpus = await generateSoakCorpus(root, {
        files: 2,
        bytes: 128 * 1024,
        images: 0,
        exactDuplicates: 0,
        nearDuplicates: 0,
      });

      // Simulate a genuine duplicate registry row that did NOT arise from
      // this run's own `prepare()` reuse detection (so `prepared.reused`
      // stays empty for every batch this run processes) -- for example
      // evidence left behind by a hypothetical resume bug that re-fingerprinted
      // an already-fingerprinted source under a brand-new source_version_id.
      // A metric that merely mirrors `prepared.reused.length` would report
      // zero here; one that inspects the registry's own fingerprinted rows
      // must report this duplicate regardless.
      const registry = await JsonlIngestRegistry.open(corpus.registryPath);
      const duplicateLocator = "/pretend/duplicate-source.md";
      const duplicateSha256 = "d".repeat(64);
      for (let i = 0; i < 2; i += 1) {
        const sourceId = `source:${randomUUID()}`;
        const sourceVersionId = `source-version:${randomUUID()}`;
        const discovered: RegistryEvent = {
          schema_version: "1.0",
          event_id: `event:${randomUUID()}`,
          recorded_at: new Date().toISOString(),
          source_id: sourceId,
          source_version_id: sourceVersionId,
          ingest_id: `ingest:${randomUUID()}`,
          from_status: null,
          to_status: "discovered",
          detail: { canonical_locator: duplicateLocator },
        };
        await registry.append(discovered);
        const fingerprinted: RegistryEvent = {
          ...discovered,
          event_id: `event:${randomUUID()}`,
          from_status: "discovered",
          to_status: "fingerprinted",
          detail: { canonical_locator: duplicateLocator, raw_sha256: duplicateSha256 },
        };
        await registry.append(fingerprinted);
      }

      const report = await runIngestSoak(corpus, { batchSize: 2 });

      expect(report.accountedSources).toBe(2);
      expect(report.duplicateRegistryRecords).toBeGreaterThanOrEqual(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
