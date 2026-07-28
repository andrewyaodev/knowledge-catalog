import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { generateSoakCorpus, runIngestSoak } from "../src/ingest/soak.js";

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
});
