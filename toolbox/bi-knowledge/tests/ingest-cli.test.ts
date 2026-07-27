import { describe, expect, test } from "bun:test";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runCli } from "../src/cli.js";

const INGEST_ID = "ingest:11111111-1111-4111-8111-111111111111";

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

async function withTempRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-cli-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function assertExists(candidate: string): Promise<void> {
  await access(candidate);
}

function manifestYaml(sourcePath: string): string {
  return [
    'schema_version: "1.0"',
    `ingest_id: ${INGEST_ID}`,
    "created_at: 2026-07-27T10:00:00.000Z",
    "sources:",
    "  - locator:",
    "      kind: local",
    `      path: "${sourcePath.replace(/\\/g, "\\\\")}"`,
  ].join("\n");
}

describe("ingest CLI", () => {
  test("prepares a local Markdown conversion request", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-cli-"));
    try {
      const sourcePath = path.join(root, "source.md");
      const manifestPath = path.join(root, "batch.yaml");
      await writeFile(sourcePath, "# Source\n\nPolicy evidence.", "utf8");
      await writeFile(
        manifestPath,
        [
          'schema_version: "1.0"',
          "ingest_id: ingest:11111111-1111-4111-8111-111111111111",
          "created_at: 2026-07-27T10:00:00.000Z",
          "sources:",
          "  - locator:",
          "      kind: local",
          `      path: "${sourcePath.replace(/\\/g, "\\\\")}"`,
        ].join("\n"),
        "utf8",
      );

      const lines: string[] = [];
      await runCli(
        ["node", "cli", "ingest-prepare", "--manifest", manifestPath, "--workspace", root],
        { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      );
      expect(lines.join("\n")).toContain('"requests"');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("runs the full ingest workflow end to end: prepare, finalize, analyze, propose, and validate", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      expect(prepareResult.code).toBe(0);
      const prepared = jsonOutput(prepareResult);
      expect(prepared.requests).toHaveLength(1);
      expect(prepared.reused).toHaveLength(0);
      expect(prepared.failures).toHaveLength(0);
      const { source_id: sourceId, source_version_id: sourceVersionId, request_path: requestPath } =
        prepared.requests[0];
      await assertExists(requestPath);

      const convertedPath = path.join(root, "converted.md");
      await writeFile(convertedPath, markdownBody, "utf8");
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Support case escalation policy describing SLA thresholds and Tier 2 handoff.",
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
      const finalized = jsonOutput(finalizeResult);
      expect(finalized.issues).toEqual([]);
      await assertExists(finalized.envelope_path);
      await assertExists(finalized.snapshot_path);
      await assertExists(finalized.report_path);

      const analyzeResult = await invokeCli([
        "ingest-analyze",
        "--ingest-id",
        INGEST_ID,
        "--workspace",
        root,
      ]);
      expect(analyzeResult.code).toBe(0);
      const analyzed = jsonOutput(analyzeResult);
      expect(analyzed.ingest_id).toBe(INGEST_ID);
      expect(analyzed.candidates).toHaveLength(1);
      expect(analyzed.candidates[0].source_id).toBe(sourceId);
      expect(analyzed.candidates[0].source_version_id).toBe(sourceVersionId);
      expect(Array.isArray(analyzed.candidates[0].duplicates)).toBe(true);

      const domainId = "support-ops";
      await mkdir(path.join(root, "domains", domainId), { recursive: true });
      await writeFile(
        path.join(root, "domains", domainId, "domain.yaml"),
        ["reviewers:", "  - reviewer.a@example.com", "  - reviewer.b@example.com"].join("\n"),
        "utf8",
      );

      const proposalPath = path.join(root, "proposal.json");
      await writeFile(
        proposalPath,
        JSON.stringify({
          ingest_id: INGEST_ID,
          domain_id: domainId,
          section: "concepts",
          page: {
            type: "business-concept",
            title: "Escalated case",
            description: "Defines when a support case enters escalation for Tier 2 handling.",
            knowledge_id: "support.concept.escalated-case",
            owner: "owner@example.com",
            last_reviewed: "2026-07-27",
            tags: ["support", "escalation"],
            related: [],
            sources: [sourceId],
            aliases: [],
          },
          body: "# Escalated case\n\nA case is escalated once it exceeds the approved SLA threshold.",
          evidence: {
            provider_status: "verified",
            warnings: [],
            uncertainties: [],
            duplicate_decisions: [],
          },
          source_references: [
            {
              type: "source-reference",
              title: "Source reference for escalation policy",
              description: "Accepted evidence captured for this source during ingest.",
              knowledge_id: sourceId,
              owner: "owner@example.com",
              last_reviewed: "2026-07-27",
              tags: ["support", "source"],
              related: [],
              sources: [],
              aliases: [],
              source_url: "https://dev.azure.com/example/example/_git/example?path=/escalation-policy.md",
              captured_on: "2026-07-27",
              classification: "Internal",
            },
          ],
          accepted_snapshots: [{ source_id: sourceId, source_version_id: sourceVersionId }],
        }),
        "utf8",
      );

      const proposeResult = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(proposeResult.code).toBe(0);
      const proposed = jsonOutput(proposeResult);
      await assertExists(proposed.proposed_path);
      for (const referencePath of proposed.reference_paths as string[]) {
        await assertExists(referencePath);
      }
      await assertExists(proposed.review_path);

      // The CLI must never write directly into a governed domain's folder --
      // only into the ingest workspace, awaiting a human-reviewed relocation.
      expect(proposed.proposed_path.split(path.sep)).toContain("ingest");
      expect(proposed.review_path.split(path.sep)).toContain("ingest");
      for (const referencePath of proposed.reference_paths as string[]) {
        expect(referencePath.split(path.sep)).toContain("ingest");
      }

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(0);
      const validated = jsonOutput(validateResult);
      expect(validated).toEqual({ valid: true, issues: [] });
    });
  });

  test("ingest-validate reports success when no ingest directory exists yet", async () => {
    await withTempRoot(async (root) => {
      const result = await invokeCli(["ingest-validate", "--source", root]);
      expect(result.code).toBe(0);
      expect(jsonOutput(result)).toEqual({ valid: true, issues: [] });
    });
  });

  test("ingest-validate fails when an accepted snapshot's markdown is missing", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nRetention windows are governed centrally.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      const prepared = jsonOutput(prepareResult);
      const { source_id: sourceId, source_version_id: sourceVersionId } = prepared.requests[0];

      const convertedPath = path.join(root, "converted.md");
      await writeFile(convertedPath, markdownBody, "utf8");
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Central policy describing retention windows for governed records.",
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
      const finalized = jsonOutput(finalizeResult);

      await rm(finalized.snapshot_path, { force: true });

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(validated.valid).toBe(false);
      expect(validated.issues.length).toBeGreaterThan(0);
      expect(
        validated.issues.some((issue: string) => issue.includes("Missing markdown snapshot")),
      ).toBe(true);
    });
  });

  test("ingest-cleanup discards a converted source version's staged evidence", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "draft-notes.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Draft notes\n\nInternal notes captured for later review.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      const prepared = jsonOutput(prepareResult);
      const { source_id: sourceId, source_version_id: sourceVersionId } = prepared.requests[0];

      const convertedPath = path.join(root, "converted.md");
      await writeFile(convertedPath, markdownBody, "utf8");
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Internal draft notes retained for later review, not yet ready for promotion.",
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
        INGEST_ID,
        "--source-version",
        sourceVersionId,
        "--workspace",
        root,
      ]);
      expect(cleanupResult.code).toBe(0);
      const cleaned = jsonOutput(cleanupResult);
      expect(cleaned.status).toBe("discarded");
      expect(cleaned.source_id).toBe(sourceId);
      expect(cleaned.source_version_id).toBe(sourceVersionId);
      expect(typeof cleaned.event_id).toBe("string");
    });
  });
});
