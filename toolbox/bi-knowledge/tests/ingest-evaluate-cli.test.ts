import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runCli } from "../src/cli.js";
import { IngestBatchCoordinator } from "../src/ingest/batch.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";

interface CliResult {
  code: number;
  stdout: string[];
  stderr: string[];
}

async function invokeCli(args: readonly string[]): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await runCli(["node", "cli", ...args], {
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
  });
  return { code, stdout, stderr };
}

function jsonOutput(result: CliResult): any {
  return JSON.parse(result.stdout.join("\n"));
}

/** Parses the single structured `{error:{code,message}}` stderr line every CLI command failure emits. */
function errorOutput(result: CliResult): { code: string; message: string } {
  const parsed = JSON.parse(result.stderr.join("\n"));
  return parsed.error;
}

async function withTempRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-evaluate-cli-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function assertExists(candidate: string): Promise<void> {
  await access(candidate);
}

async function assertMissing(candidate: string): Promise<void> {
  await expect(access(candidate)).rejects.toBeTruthy();
}

function manifestYamlMulti(sourcePaths: readonly string[], ingestId: string): string {
  const lines = [
    'schema_version: "1.0"',
    `ingest_id: ${ingestId}`,
    "created_at: 2026-07-27T10:00:00.000Z",
    "sources:",
  ];
  for (const sourcePath of sourcePaths) {
    lines.push("  - locator:", "      kind: local", `      path: "${sourcePath.replace(/\\/g, "\\\\")}"`);
  }
  return lines.join("\n");
}

/**
 * Writes `content` to the exact Markdown path a request's durable
 * conversion request declares as its output -- the `converted.md` sibling
 * of `envelopePath`. `ingest-finalize` now fails closed unless a
 * submission's `markdown_path` matches this exact declared path (see
 * `declaredMarkdownPathFor` in `src/ingest/conversion.ts`), so every test
 * that drives `ingest-finalize` through the real CLI must place its
 * simulated Copilot conversion output here rather than an arbitrary path.
 */
async function writeDeclaredMarkdown(envelopePath: string, content: string): Promise<string> {
  const declaredPath = path.join(path.dirname(envelopePath), "converted.md");
  await mkdir(path.dirname(declaredPath), { recursive: true });
  await writeFile(declaredPath, content, "utf8");
  return declaredPath;
}

/** The ingest pipeline's own per-manifest ceiling (`MAX_BATCH_FILES` in `contracts.ts`). */
const MAX_MANIFEST_SOURCES = 20;

/**
 * Builds `count` genuinely finalized ("converted") durable conversion
 * evidence entries under `root` by driving the real `ingest-prepare` and
 * `ingest-finalize` CLI commands, never by hand-writing envelope/snapshot
 * files. Splits the sources across `ceil(count / 20)` separate
 * `ingest-prepare` batches, since a single manifest cannot exceed
 * `MAX_MANIFEST_SOURCES` sources -- for a full 100-source production
 * evaluation this naturally produces 5 batches, mirroring the Task 11
 * brief's own "process them in >=5 reviewed Copilot batches" guidance.
 */
async function buildFinalizedEvidence(
  root: string,
  count: number,
): Promise<Array<{ sourceId: string; sourceVersionId: string; ingestId: string }>> {
  const sourcesDir = path.join(root, "sources");
  await mkdir(sourcesDir, { recursive: true });
  const results: Array<{ sourceId: string; sourceVersionId: string }> = [];

  for (let start = 0; start < count; start += MAX_MANIFEST_SOURCES) {
    const end = Math.min(start + MAX_MANIFEST_SOURCES, count);
    const batchPaths: string[] = [];
    const batchBodies: string[] = [];
    for (let i = start; i < end; i += 1) {
      const sourcePath = path.join(sourcesDir, `source-${i}.md`);
      const body = `# Source ${i}\n\nBody text for evaluation source ${i}.\n`;
      await writeFile(sourcePath, body, "utf8");
      batchPaths.push(sourcePath);
      batchBodies.push(body);
    }

    const ingestId = `ingest:${randomUUID()}`;
    const manifestPath = path.join(root, `evidence-batch-${start}.yaml`);
    await writeFile(manifestPath, manifestYamlMulti(batchPaths, ingestId), "utf8");

    const prepareResult = await invokeCli([
      "ingest-prepare",
      "--manifest",
      manifestPath,
      "--workspace",
      root,
    ]);
    if (prepareResult.code !== 0) {
      throw new Error(`fixture setup: ingest-prepare failed: ${prepareResult.stderr.join("\n")}`);
    }
    const prepared = jsonOutput(prepareResult);
    expect(prepared.requests).toHaveLength(batchPaths.length);

    for (let i = 0; i < prepared.requests.length; i += 1) {
      const request = prepared.requests[i];
      const body = batchBodies[i];
      const convertedPath = await writeDeclaredMarkdown(request.envelope_path, body);
      const submissionPath = path.join(root, `submission-${request.source_version_id}.json`);
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: request.source_id,
          source_version_id: request.source_version_id,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: `Summary for evaluation source ${start + i} describing its body text content.`,
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );

      const finalizeResult = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionPath,
        "--workspace",
        root,
      ]);
      if (finalizeResult.code !== 0) {
        throw new Error(`fixture setup: ingest-finalize failed: ${finalizeResult.stderr.join("\n")}`);
      }

      results.push({
        sourceId: request.source_id,
        sourceVersionId: request.source_version_id,
        ingestId,
      });
    }
  }

  return results;
}

/**
 * The brief's own exact example rubric record values (source_id swapped
 * per call), which uniformly pass every gate: 100% provenance/coverage,
 * 11/12≈91.7% diagram recall, 9/10=90% relationship precision (exactly at
 * the threshold), 100% summary support and uncertainty accounting.
 */
function baselineRubricRecord(sourceId: string): Record<string, unknown> {
  return {
    source_id: sourceId,
    provenance_complete: true,
    expected_structures: 20,
    represented_structures: 20,
    readable_diagram_labels: 12,
    recovered_diagram_labels: 11,
    asserted_relationships: 10,
    correct_relationships: 9,
    summary_supported: true,
    uncertainty_complete: true,
    reviewer: "reviewer@example.com",
    reviewed_at: "2026-07-27T10:00:00Z",
    notes: "",
  };
}

describe("ingest-evaluate CLI", () => {
  test("fails closed when --workspace, --rubric, or --report are missing", async () => {
    await withTempRoot(async (root) => {
      const result = await invokeCli(["ingest-evaluate", "--workspace", root]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.message).toContain("--rubric");
      expect(error.message).toContain("--report");
    });
  });

  test("fails closed with invalid_input when a rubric record violates a numerator/denominator invariant", async () => {
    await withTempRoot(async (root) => {
      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      const badRecord = {
        ...baselineRubricRecord(`source:${randomUUID()}`),
        correct_relationships: 11, // exceeds asserted_relationships: 10
      };
      await writeFile(rubricPath, JSON.stringify([badRecord]), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.code).toBe("invalid_input");
      await assertMissing(reportPath);
    });
  });

  test("fails closed when the rubric does not contain exactly 100 records", async () => {
    await withTempRoot(async (root) => {
      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      const records = [0, 1, 2].map(() => baselineRubricRecord(`source:${randomUUID()}`));
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.message).toContain("100");
      expect(error.message).toContain("3");
      await assertMissing(reportPath);
    });
  });

  test("fails closed when fewer than 20 rubric records report readable diagram labels", async () => {
    await withTempRoot(async (root) => {
      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      const records = Array.from({ length: 100 }, (_, i) => {
        const record = baselineRubricRecord(`source:${randomUUID()}`);
        if (i >= 19) {
          record.readable_diagram_labels = 0;
          record.recovered_diagram_labels = 0;
        }
        return record;
      });
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.message).toContain("20");
      expect(error.message).toContain("19");
      await assertMissing(reportPath);
    });
  });

  test("fails closed when rubric sources have no finalized durable evidence in the workspace", async () => {
    await withTempRoot(async (root) => {
      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      const firstSourceId = `source:${randomUUID()}`;
      const records = Array.from({ length: 100 }, () => baselineRubricRecord(`source:${randomUUID()}`));
      records[0].source_id = firstSourceId;
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.message).toContain(firstSourceId);
      await assertMissing(reportPath);
    });
  });

  test("fails closed and reports a discarded source distinctly from missing evidence", async () => {
    await withTempRoot(async (root) => {
      const ingestId = `ingest:${randomUUID()}`;
      const sourcePath = path.join(root, "discarded-source.md");
      const body = "# Discarded Source\n\nBody text for the discarded evaluation source.\n";
      await writeFile(sourcePath, body, "utf8");
      const manifestPath = path.join(root, "discard-batch.yaml");
      await writeFile(manifestPath, manifestYamlMulti([sourcePath], ingestId), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      expect(prepareResult.code).toBe(0);
      const prepared = jsonOutput(prepareResult);
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
        prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, body);
      const submissionPath = path.join(root, "discarded-submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Summary describing the discarded evaluation source for this CLI test scenario.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );
      const finalizeResult = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionPath,
        "--workspace",
        root,
      ]);
      expect(finalizeResult.code).toBe(0);

      const cleanupResult = await invokeCli([
        "ingest-cleanup",
        "--ingest-id",
        ingestId,
        "--source-version",
        sourceVersionId,
        "--workspace",
        root,
      ]);
      expect(cleanupResult.code).toBe(0);
      expect(jsonOutput(cleanupResult).status).toBe("discarded");

      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      const records = Array.from({ length: 100 }, () => baselineRubricRecord(`source:${randomUUID()}`));
      records[0].source_id = sourceId;
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const error = errorOutput(result);
      expect(error.message).toContain(sourceId);
      expect(error.message.toLowerCase()).toContain("discarded");
      await assertMissing(reportPath);
    });
  });

  test("accepts durable finalized evidence after proposal and promotion", async () => {
    await withTempRoot(async (root) => {
      const evidence = await buildFinalizedEvidence(root, 100);
      expect(evidence).toHaveLength(100);

      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);
      await coordinator.markPromotionProposed({
        ...evidence[0],
        fromStatus: "converted",
      });
      await coordinator.markPromotionProposed({
        ...evidence[1],
        fromStatus: "converted",
      });
      await registry.append({
        schema_version: "1.0",
        event_id: `event:${randomUUID()}`,
        recorded_at: "2026-07-27T12:00:00Z",
        source_id: evidence[1].sourceId,
        source_version_id: evidence[1].sourceVersionId,
        ingest_id: evidence[1].ingestId,
        from_status: "promotion-proposed",
        to_status: "promoted",
        detail: {},
      });

      const records = evidence.map((entry) => baselineRubricRecord(entry.sourceId));
      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).toBe(0);
      const output = jsonOutput(result);
      expect(output.passed).toBe(true);
      expect(output.sample_size).toBe(100);
      expect(output.diagram_file_count).toBe(100);
      expect(output.gates.every((gate: any) => gate.status === "passed")).toBe(true);

      await assertExists(reportPath);
      const reportOnDisk = JSON.parse(await readFile(reportPath, "utf8"));
      expect(reportOnDisk.passed).toBe(true);
      expect(reportOnDisk.sample_size).toBe(100);
    });
  }, 60000);

  test("fails a specific gate and still writes the report when aggregate precision drops below threshold", async () => {
    await withTempRoot(async (root) => {
      const evidence = await buildFinalizedEvidence(root, 100);
      const records = evidence.map((entry) => baselineRubricRecord(entry.sourceId));
      records[0].correct_relationships = 8; // was 9; aggregate precision drops to 899/1000 = 0.899

      const rubricPath = path.join(root, "rubric.json");
      const reportPath = path.join(root, "report.json");
      await writeFile(rubricPath, JSON.stringify(records), "utf8");

      const result = await invokeCli([
        "ingest-evaluate",
        "--workspace",
        root,
        "--rubric",
        rubricPath,
        "--report",
        reportPath,
      ]);
      expect(result.code).not.toBe(0);
      const output = jsonOutput(result);
      expect(output.passed).toBe(false);
      const precisionGate = output.gates.find((gate: any) => gate.id === "diagram_relationship_precision");
      expect(precisionGate.status).toBe("failed");
      expect(precisionGate.value).toBeCloseTo(0.899, 5);
      const otherGates = output.gates.filter((gate: any) => gate.id !== "diagram_relationship_precision");
      expect(otherGates.every((gate: any) => gate.status === "passed")).toBe(true);

      await assertExists(reportPath);
      const reportOnDisk = JSON.parse(await readFile(reportPath, "utf8"));
      expect(reportOnDisk.passed).toBe(false);
    });
  }, 60000);
});
