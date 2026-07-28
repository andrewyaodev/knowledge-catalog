import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runCli, type CliDependencies } from "../src/cli.js";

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

async function invokeCliWithDeps(
  args: readonly string[],
  deps: CliDependencies,
): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await runCli(
    ["node", "cli", ...args],
    { stdout: (line) => stdout.push(line), stderr: (line) => stderr.push(line) },
    deps,
  );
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

async function assertMissing(candidate: string): Promise<void> {
  await expect(access(candidate)).rejects.toBeTruthy();
}

async function registryEvents(root: string): Promise<any[]> {
  const raw = await readFile(path.join(root, "registry.jsonl"), "utf8");
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
}

async function eventsFor(root: string, sourceVersionId: string, toStatus: string): Promise<any[]> {
  const events = await registryEvents(root);
  return events.filter(
    (event) => event.source_version_id === sourceVersionId && event.to_status === toStatus,
  );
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

function manifestYamlMulti(sourcePaths: readonly string[]): string {
  const lines = ['schema_version: "1.0"', `ingest_id: ${INGEST_ID}`, "created_at: 2026-07-27T10:00:00.000Z", "sources:"];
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
      const { source_id: sourceId, source_version_id: sourceVersionId, request_path: requestPath, envelope_path: envelopePath } =
        prepared.requests[0];
      await assertExists(requestPath);

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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

      // A durably successful propose must append an authoritative promotion-proposed
      // lifecycle event for every accepted source version -- the review package alone
      // is not sufficient; the registry must reflect that promotion was proposed.
      const proposedEvents = await eventsFor(root, sourceVersionId, "promotion-proposed");
      expect(proposedEvents).toHaveLength(1);
      expect(proposedEvents[0].from_status).toBe("converted");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(0);
      const validated = jsonOutput(validateResult);
      expect(validated).toEqual({ valid: true, incomplete: false, issues: [] });
    });
  });

  test("ingest-propose is retry-safe: re-running the exact already-written proposal does not duplicate or corrupt promotion-proposed state", async () => {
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
      const prepared = jsonOutput(prepareResult);
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root]);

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

      const firstPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(firstPropose.code).toBe(0);

      const secondPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(secondPropose.code).toBe(0);
      expect(jsonOutput(secondPropose)).toEqual(jsonOutput(firstPropose));

      const proposedEvents = await eventsFor(root, sourceVersionId, "promotion-proposed");
      expect(proposedEvents).toHaveLength(1);
    });
  });

  test("ingest-propose retry reconciles a partially-completed multi-source proposal after a simulated hard-kill", async () => {
    await withTempRoot(async (root) => {
      const sourceAPath = path.join(root, "escalation-policy.md");
      const sourceBPath = path.join(root, "escalation-runbook.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownA =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      const markdownB =
        "# Escalation Runbook\n\nOn-call engineers page Tier 2 once the escalation policy criteria are met.\n";
      await writeFile(sourceAPath, markdownA, "utf8");
      await writeFile(sourceBPath, markdownB, "utf8");
      await writeFile(manifestPath, manifestYamlMulti([sourceAPath, sourceBPath]), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      expect(prepareResult.code).toBe(0);
      const prepared = jsonOutput(prepareResult);
      expect(prepared.requests).toHaveLength(2);

      // ingest-prepare processes manifest sources sequentially, so request
      // order mirrors the manifest's source order (A, then B).
      const [requestA, requestB] = prepared.requests;
      expect(requestA).toBeTruthy();
      expect(requestB).toBeTruthy();

      const finalizeOne = async (request: any, markdownBody: string) => {
        const convertedPath = await writeDeclaredMarkdown(request.envelope_path, markdownBody);
        const submissionPath = path.join(root, `submission-${request.source_id.split(":")[1]}.json`);
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: request.source_id,
            source_version_id: request.source_version_id,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: convertedPath,
            summary: "Support escalation evidence captured during ingest.",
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
      };

      await finalizeOne(requestA, markdownA);
      await finalizeOne(requestB, markdownB);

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
            sources: [requestA.source_id, requestB.source_id],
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
              knowledge_id: requestA.source_id,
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
            {
              type: "source-reference",
              title: "Source reference for escalation runbook",
              description: "Accepted evidence captured for this source during ingest.",
              knowledge_id: requestB.source_id,
              owner: "owner@example.com",
              last_reviewed: "2026-07-27",
              tags: ["support", "source"],
              related: [],
              sources: [],
              aliases: [],
              source_url: "https://dev.azure.com/example/example/_git/example?path=/escalation-runbook.md",
              captured_on: "2026-07-27",
              classification: "Internal",
            },
          ],
          accepted_snapshots: [
            { source_id: requestA.source_id, source_version_id: requestA.source_version_id },
            { source_id: requestB.source_id, source_version_id: requestB.source_version_id },
          ],
        }),
        "utf8",
      );

      const firstPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(firstPropose.code).toBe(0);
      const firstProposed = jsonOutput(firstPropose);

      // Sanity: a clean first run marks both source versions promotion-proposed.
      expect(await eventsFor(root, requestA.source_version_id, "promotion-proposed")).toHaveLength(1);
      expect(await eventsFor(root, requestB.source_version_id, "promotion-proposed")).toHaveLength(1);

      // Snapshot every durable proposal artifact's exact bytes before the
      // simulated hard-kill repair, to later assert the retry left them untouched.
      const reviewBefore = await readFile(firstProposed.review_path, "utf8");
      const proposedPageBefore = await readFile(firstProposed.proposed_path, "utf8");
      const referencesBefore = await Promise.all(
        (firstProposed.reference_paths as string[]).map((referencePath) => readFile(referencePath, "utf8")),
      );

      // Simulate a hard-kill: the review/page/reference files were durably
      // written, and source A's promotion-proposed event was appended, but the
      // process died before source B's event reached the registry.
      const registryPath = path.join(root, "registry.jsonl");
      const rawRegistry = await readFile(registryPath, "utf8");
      const lines = rawRegistry.split("\n");
      let removed = false;
      const rewound = lines.filter((line) => {
        if (removed || !line.trim()) {
          return true;
        }
        const parsed = JSON.parse(line);
        if (
          parsed.source_version_id === requestB.source_version_id &&
          parsed.to_status === "promotion-proposed"
        ) {
          removed = true;
          return false;
        }
        return true;
      });
      expect(removed).toBe(true);
      await writeFile(registryPath, rewound.join("\n"), "utf8");

      expect(await eventsFor(root, requestA.source_version_id, "promotion-proposed")).toHaveLength(1);
      expect(await eventsFor(root, requestB.source_version_id, "promotion-proposed")).toHaveLength(0);

      const retryPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(retryPropose.code).toBe(0);
      expect(jsonOutput(retryPropose)).toEqual(firstProposed);

      // Repaired: source A must not be duplicated, source B must now be present,
      // and every durable file must remain byte-for-byte unchanged.
      expect(await eventsFor(root, requestA.source_version_id, "promotion-proposed")).toHaveLength(1);
      expect(await eventsFor(root, requestB.source_version_id, "promotion-proposed")).toHaveLength(1);

      expect(await readFile(firstProposed.review_path, "utf8")).toBe(reviewBefore);
      expect(await readFile(firstProposed.proposed_path, "utf8")).toBe(proposedPageBefore);
      const referencesAfter = await Promise.all(
        (firstProposed.reference_paths as string[]).map((referencePath) => readFile(referencePath, "utf8")),
      );
      expect(referencesAfter).toEqual(referencesBefore);
    });
  });

  test("ingest-propose retry with byte-identical content succeeds idempotently, but a changed body/warning/provider_status/duplicate_decisions/reference fails closed without overwriting the original evidence (final review finding #2)", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
        prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root]);

      const domainId = "support-ops";
      await mkdir(path.join(root, "domains", domainId), { recursive: true });
      await writeFile(
        path.join(root, "domains", domainId, "domain.yaml"),
        ["reviewers:", "  - reviewer.a@example.com", "  - reviewer.b@example.com"].join("\n"),
        "utf8",
      );

      const buildProposal = (overrides: { body?: string; warnings?: string[]; providerStatus?: string }) => ({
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
        body:
          overrides.body ??
          "# Escalated case\n\nA case is escalated once it exceeds the approved SLA threshold.",
        evidence: {
          provider_status: overrides.providerStatus ?? "verified",
          warnings: overrides.warnings ?? [],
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
      });

      const proposalPath = path.join(root, "proposal.json");
      await writeFile(proposalPath, JSON.stringify(buildProposal({})), "utf8");

      const firstPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(firstPropose.code).toBe(0);
      const firstProposed = jsonOutput(firstPropose);

      const reviewBefore = await readFile(firstProposed.review_path, "utf8");
      const proposedPageBefore = await readFile(firstProposed.proposed_path, "utf8");

      // Byte-identical retry (the exact same proposal file, unchanged):
      // must still succeed idempotently and must not duplicate the
      // promotion-proposed lifecycle event.
      const identicalRetry = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(identicalRetry.code).toBe(0);
      expect(jsonOutput(identicalRetry)).toEqual(firstProposed);
      expect(await eventsFor(root, sourceVersionId, "promotion-proposed")).toHaveLength(1);

      // Changed body: same ids/knowledge_id/source_version_ids (what the old,
      // narrow isIdenticalRetry check alone compared), but different durable
      // content. Must fail closed -- never silently "succeed" while quietly
      // keeping the stale evidence, and never overwrite it either.
      const changedBodyPath = path.join(root, "proposal-changed-body.json");
      await writeFile(
        changedBodyPath,
        JSON.stringify(buildProposal({ body: "# Escalated case\n\nCHANGED body text that must not be silently accepted." })),
        "utf8",
      );
      const changedBodyResult = await invokeCli([
        "ingest-propose",
        "--proposal",
        changedBodyPath,
        "--workspace",
        root,
      ]);
      expect(changedBodyResult.code).toBe(1);
      expect(await readFile(firstProposed.review_path, "utf8")).toBe(reviewBefore);
      expect(await readFile(firstProposed.proposed_path, "utf8")).toBe(proposedPageBefore);

      // Changed warning: same reasoning, different field.
      const changedWarningPath = path.join(root, "proposal-changed-warning.json");
      await writeFile(
        changedWarningPath,
        JSON.stringify(buildProposal({ warnings: ["A new warning that was not present in the original proposal."] })),
        "utf8",
      );
      const changedWarningResult = await invokeCli([
        "ingest-propose",
        "--proposal",
        changedWarningPath,
        "--workspace",
        root,
      ]);
      expect(changedWarningResult.code).toBe(1);
      expect(await readFile(firstProposed.review_path, "utf8")).toBe(reviewBefore);

      // Changed provider_status: same reasoning, different field.
      const changedProviderStatusPath = path.join(root, "proposal-changed-provider-status.json");
      await writeFile(
        changedProviderStatusPath,
        JSON.stringify(buildProposal({ providerStatus: "provider_unverifiable" })),
        "utf8",
      );
      const changedProviderStatusResult = await invokeCli([
        "ingest-propose",
        "--proposal",
        changedProviderStatusPath,
        "--workspace",
        root,
      ]);
      expect(changedProviderStatusResult.code).toBe(1);
      expect(await readFile(firstProposed.review_path, "utf8")).toBe(reviewBefore);

      // Still exactly one promotion-proposed event throughout -- every
      // failed-closed retry above must not have appended a duplicate or
      // corrupted lifecycle event either.
      expect(await eventsFor(root, sourceVersionId, "promotion-proposed")).toHaveLength(1);
    });
  });

  test("ingest-propose validates proposal frontmatter before computing any proposal paths, rejecting a crafted knowledge_id attempting path traversal before any file is read or written (final review finding rf9)", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Escalation Policy\n\nEvidence used only to prove path traversal is rejected.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
        prepared.requests[0];
      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Evidence used only to prove path traversal via knowledge_id is rejected up front.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );
      await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root]);

      const domainId = "support-ops";
      await mkdir(path.join(root, "domains", domainId), { recursive: true });
      await writeFile(
        path.join(root, "domains", domainId, "domain.yaml"),
        ["reviewers:", "  - reviewer.a@example.com", "  - reviewer.b@example.com"].join("\n"),
        "utf8",
      );

      // `resolveProposalPaths` nests a review file exactly 9 directories below
      // the workspace root (ingest/batches/<id>/promotion/proposed-pages/
      // domains/<domainId>/review/<section>/<knowledgeId>.review.json), so a
      // knowledge_id of nine "../" segments plus a name resolves the review
      // path to exactly `<root>/<name>.review.json`. Placing a *directory*
      // there (not a file) turns an unvalidated, attacker-controlled read
      // attempt into a loud, distinctive EISDIR failure -- proof the code
      // actually tried to read at the escaped location -- versus a clean
      // schema-validation error if knowledge_id is validated first, before
      // any path is ever computed or touched.
      const traversalKnowledgeId = `${"../".repeat(9)}sentinel-marker`;
      const sentinelDir = path.join(root, "sentinel-marker.review.json");
      await mkdir(sentinelDir, { recursive: true });

      // `ingestProposalFileSchema` only requires `page` to be a plain object
      // of unknown values -- it does NOT validate this nested knowledge_id's
      // shape. Before this fix, the CLI cast `proposal.page` straight to
      // `BusinessPageFrontmatter` (an unchecked `as unknown as` cast) and
      // used this exact value to compute proposal paths and read an
      // existing review from disk -- all before pageFrontmatterSchema.parse
      // ever ran deep inside buildPromotionProposal.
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
            knowledge_id: traversalKnowledgeId,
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
      expect(proposeResult.code).toBe(1);
      expect(proposeResult.stdout).toEqual([]);

      // The failure must be a clean, structured schema-validation error
      // (Zod's "invalid_input") -- not an EISDIR/filesystem error, which
      // would prove an unvalidated read attempt reached the escaped
      // sentinel path before validation ran.
      const error = JSON.parse(proposeResult.stderr.join("\n")).error;
      expect(error.code).toBe("invalid_input");
      expect(error.code).not.toBe("EISDIR");

      // The sentinel directory must remain completely untouched: still an
      // empty directory, never read as a file.
      expect(await readdir(sentinelDir)).toEqual([]);

      // Fail closed before any proposal artifact is created anywhere under
      // this ingest's promotion directory.
      const promotionDir = path.join(root, "ingest", "batches", INGEST_ID.split(":")[1], "promotion");
      await expect(access(promotionDir)).rejects.toBeTruthy();

      // The registry must also remain untouched by this rejected attempt.
      expect(await eventsFor(root, sourceVersionId, "promotion-proposed")).toHaveLength(0);
    });
  });

  test("ingest-propose fails structured when an accepted snapshot's actual latest state is ineligible for promotion-proposed", async () => {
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
      const prepared = jsonOutput(prepareResult);
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root]);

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

      const firstPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(firstPropose.code).toBe(0);

      // Force the source version to an ineligible terminal state directly in the
      // registry, simulating an out-of-band discard after the proposal was made.
      const registryPath = path.join(root, "registry.jsonl");
      const rawRegistry = await readFile(registryPath, "utf8");
      const lastEvent = JSON.parse(
        rawRegistry
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .pop()!,
      );
      const discardedEvent = {
        ...lastEvent,
        event_id: `event:${randomUUID()}`,
        recorded_at: "2026-07-27T11:00:00.000Z",
        from_status: "promotion-proposed",
        to_status: "discarded",
        detail: {},
      };
      await writeFile(registryPath, `${rawRegistry}${JSON.stringify(discardedEvent)}\n`, "utf8");

      const retryPropose = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPath,
        "--workspace",
        root,
      ]);
      expect(retryPropose.code).toBe(1);
      expect(retryPropose.stdout).toEqual([]);
      expect(retryPropose.stderr).toHaveLength(1);
      const errorPayload = JSON.parse(retryPropose.stderr[0]!);
      expect(errorPayload.error).toBeTruthy();
      expect(typeof errorPayload.error.code).toBe("string");
      expect(typeof errorPayload.error.message).toBe("string");
    });
  });

  test("ingest-validate reports success when no ingest directory exists yet", async () => {
    await withTempRoot(async (root) => {
      const result = await invokeCli(["ingest-validate", "--source", root]);
      expect(result.code).toBe(0);
      expect(jsonOutput(result)).toEqual({ valid: true, incomplete: false, issues: [] });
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
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      // The registry reached a settled ("converted") state for this source
      // version, so this is a genuine evidence defect, not an in-progress
      // batch; incomplete/valid are independent axes.
      expect(validated.incomplete).toBe(false);
      expect(validated.issues.length).toBeGreaterThan(0);
      expect(
        validated.issues.some((issue: any) => issue.code === "missing-markdown-snapshot"),
      ).toBe(true);
    });
  });

  test("ingest-validate reports incomplete (not valid) for a batch that has only reached fingerprinted", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "draft.md");
      const manifestPath = path.join(root, "batch.yaml");
      await writeFile(sourcePath, "# Draft\n\nNot yet converted.\n", "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepareResult = await invokeCli([
        "ingest-prepare",
        "--manifest",
        manifestPath,
        "--workspace",
        root,
      ]);
      expect(prepareResult.code).toBe(0);

      // No source version here has reached a settled status yet -- an
      // in-progress batch must never be reported as fully valid.
      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(validated.valid).toBe(false);
      expect(validated.incomplete).toBe(true);
    });
  });

  test("ingest-validate reports a structured issue instead of crashing on a malformed registry", async () => {
    await withTempRoot(async (root) => {
      await mkdir(path.join(root, "ingest"), { recursive: true });
      await writeFile(path.join(root, "registry.jsonl"), "not-json{{{\n", "utf8");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      expect(validateResult.stderr).toEqual([]);
      const validated = jsonOutput(validateResult);
      expect(validated.valid).toBe(false);
      expect(validated.issues.some((issue: any) => issue.code === "invalid-registry")).toBe(true);
    });
  });

  test("ingest-validate flags an orphan envelope with no matching registry history", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nBaseline evidence for the orphan-envelope test.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Baseline evidence used to fabricate an orphaned snapshot pair.",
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

      // Fabricate an orphan snapshot: copy the real, hash-consistent
      // envelope + markdown pair verbatim into a brand-new snapshot
      // directory, re-keyed to ids that never appear in the registry.
      const orphanSourceId = "source:99999999-9999-4999-8999-999999999999";
      const orphanSourceVersionId = "source-version:88888888-8888-4888-8888-888888888888";
      const orphanDir = path.join(
        root,
        "ingest",
        "snapshots",
        "99999999-9999-4999-8999-999999999999",
        "88888888-8888-4888-8888-888888888888",
      );
      await mkdir(orphanDir, { recursive: true });
      const realEnvelope = JSON.parse(await readFile(finalized.envelope_path, "utf8"));
      const orphanEnvelope = {
        ...realEnvelope,
        source_id: orphanSourceId,
        source_version_id: orphanSourceVersionId,
      };
      await writeFile(
        path.join(orphanDir, "envelope.json"),
        JSON.stringify(orphanEnvelope, null, 2),
        "utf8",
      );
      await writeFile(path.join(orphanDir, "converted.md"), markdownBody, "utf8");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(validated.issues.some((issue: any) => issue.code === "orphan-envelope")).toBe(true);
    });
  });

  test("ingest-validate flags a converted source version missing its conversion report", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nEvidence for the missing-report test.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Evidence used to exercise the missing conversion report check.",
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

      await rm(finalized.report_path, { force: true });

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some((issue: any) => issue.code === "converted-missing-report"),
      ).toBe(true);
    });
  });

  test("ingest-validate flags a converted source version missing its envelope entirely", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nEvidence for the missing-envelope test.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Evidence used to exercise the missing conversion envelope check.",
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

      await rm(finalized.envelope_path, { force: true });

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some((issue: any) => issue.code === "converted-missing-envelope"),
      ).toBe(true);
    });
  });

  test("ingest-validate flags an illegal registry transition discovered during replay", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nEvidence for the illegal-transition test.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Evidence used to exercise the illegal-transition replay check.",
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

      // Hand-corrupt the registry: "converted" -> "converting" is not a
      // legal transition (converted only leads to promotion-proposed,
      // deferred, or discarded).
      const registryPath = path.join(root, "registry.jsonl");
      const illegalEvent = {
        schema_version: "1.0",
        event_id: "event:12312312-1231-4231-8231-123123123123",
        recorded_at: "2026-07-27T11:00:00.000Z",
        source_id: sourceId,
        source_version_id: sourceVersionId,
        ingest_id: INGEST_ID,
        from_status: "converted",
        to_status: "converting",
        detail: {},
      };
      const existing = await readFile(registryPath, "utf8");
      await writeFile(registryPath, `${existing}${JSON.stringify(illegalEvent)}\n`, "utf8");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some((issue: any) => issue.code === "illegal-transition"),
      ).toBe(true);
    });
  });

  test("ingest-validate flags a converting source version with no matching request file", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nEvidence pending conversion.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const {
        source_id: sourceId,
        source_version_id: sourceVersionId,
        request_path: requestPath,
        envelope_path: envelopePath,
      } = prepared.requests[0];

      // Drive the source version into "converting" (durably recorded) via a
      // submission that points at the correct, declared markdown path but
      // whose content Copilot never actually wrote there yet -- mirroring
      // the retry-safe finalize flow -- then remove the request file that
      // prepare wrote.
      const missingMarkdownPath = path.join(path.dirname(envelopePath), "converted.md");
      const badSubmissionPath = path.join(root, "submission-bad.json");
      await writeFile(
        badSubmissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: missingMarkdownPath,
          summary: "Placeholder summary long enough to satisfy the schema length minimum.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );
      const firstAttempt = await invokeCli([
        "ingest-finalize",
        "--submission",
        badSubmissionPath,
        "--workspace",
        root,
      ]);
      expect(firstAttempt.code).toBe(1);

      await rm(requestPath, { force: true });

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some((issue: any) => issue.code === "converting-missing-request"),
      ).toBe(true);
    });
  });

  test("ingest-validate flags a review whose source version never reached promotion-proposed", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Policy\n\nEvidence for the not-yet-promoted review test.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Evidence that reaches converted but is never proposed for promotion.",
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

      // Hand-place a review package that claims this (merely "converted",
      // never proposed) source version was reviewed for promotion.
      const reviewDir = path.join(root, "ingest", "hand-placed-review");
      await mkdir(reviewDir, { recursive: true });
      await writeFile(
        path.join(reviewDir, "not-yet-promoted.review.json"),
        JSON.stringify({
          schema_version: "1.0",
          ingest_id: INGEST_ID,
          domain_id: "support-ops",
          section: "concepts",
          knowledge_id: "support.concept.not-yet-promoted",
          source_reference_knowledge_ids: [sourceId],
          source_version_ids: [sourceVersionId],
          duplicate_decisions: [],
          provider_status: "verified",
          warnings: [],
          uncertainties: [],
          owner: "owner@example.com",
          reviewer_group: ["reviewer.a@example.com"],
          proposed_at: "2026-07-27T12:00:00.000Z",
        }),
        "utf8",
      );

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some(
          (issue: any) => issue.code === "review-source-version-not-promoted",
        ),
      ).toBe(true);
    });
  });

  test("ingest-validate flags a review missing its proposed page or a referenced source-reference file", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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

      // Remove the promoted page and one reference file after the fact --
      // the review package now points at evidence that no longer exists.
      await rm(proposed.proposed_path, { force: true });
      for (const referencePath of proposed.reference_paths as string[]) {
        await rm(referencePath, { force: true });
      }

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some(
          (issue: any) => issue.code === "review-missing-proposed-page",
        ),
      ).toBe(true);
      expect(
        validated.issues.some(
          (issue: any) => issue.code === "review-missing-source-reference",
        ),
      ).toBe(true);
    });
  });

  test("ingest-validate flags a proposed page file that no discovered review claims", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      expect(
        (
          await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root])
        ).code,
      ).toBe(0);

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

      const proposeResult = await invokeCli(["ingest-propose", "--proposal", proposalPath, "--workspace", root]);
      expect(proposeResult.code).toBe(0);
      const proposed = jsonOutput(proposeResult);

      // Hand-place an extra Markdown page beside the real proposed page --
      // no review claims it, so it must be flagged as an orphan. A stray
      // temp-style file is placed alongside it to confirm the reverse walk
      // excludes anything that isn't a real ".md" page.
      const sectionDir = path.dirname(proposed.proposed_path as string);
      const orphanPagePath = path.join(sectionDir, "unclaimed-page.md");
      await writeFile(orphanPagePath, "# Unclaimed\n\nNo review references this page.", "utf8");
      await writeFile(path.join(sectionDir, ".unclaimed-page-leftover.tmp"), "stray temp content", "utf8");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);

      const orphanPageIssues = validated.issues.filter(
        (issue: any) => issue.code === "orphan-proposed-page",
      );
      expect(orphanPageIssues).toHaveLength(1);
      expect(orphanPageIssues[0].path).toBe(orphanPagePath);
      expect(
        validated.issues.some(
          (issue: any) => issue.code === "orphan-proposed-page" && issue.path === proposed.proposed_path,
        ),
      ).toBe(false);
    });
  });

  test("ingest-validate flags a source-reference file that no discovered review claims", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      expect(
        (
          await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root])
        ).code,
      ).toBe(0);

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

      const proposeResult = await invokeCli(["ingest-propose", "--proposal", proposalPath, "--workspace", root]);
      expect(proposeResult.code).toBe(0);
      const proposed = jsonOutput(proposeResult);

      // Hand-place an extra reference file beside the real one -- no review
      // claims it, so it must be flagged as orphan.
      const referencesDir = path.dirname((proposed.reference_paths as string[])[0]!);
      const orphanReferencePath = path.join(referencesDir, "unclaimed-reference.md");
      await writeFile(orphanReferencePath, "# Unclaimed reference\n\nNo review cites this source.", "utf8");

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);

      const orphanReferenceIssues = validated.issues.filter(
        (issue: any) => issue.code === "orphan-reference",
      );
      expect(orphanReferenceIssues).toHaveLength(1);
      expect(orphanReferenceIssues[0].path).toBe(orphanReferencePath);
      expect(
        validated.issues.some(
          (issue: any) =>
            issue.code === "orphan-reference" &&
            (proposed.reference_paths as string[]).includes(issue.path),
        ),
      ).toBe(false);
    });
  });

  test("ingest-validate does not flag a source reference shared by two valid reviews as orphan", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "escalation-policy.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody =
        "# Escalation Policy\n\nWhen a support case exceeds the approved SLA threshold it must escalate to Tier 2.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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
      expect(
        (
          await invokeCli(["ingest-finalize", "--submission", submissionPath, "--workspace", root])
        ).code,
      ).toBe(0);

      const domainId = "support-ops";
      await mkdir(path.join(root, "domains", domainId), { recursive: true });
      await writeFile(
        path.join(root, "domains", domainId, "domain.yaml"),
        ["reviewers:", "  - reviewer.a@example.com", "  - reviewer.b@example.com"].join("\n"),
        "utf8",
      );

      // Both business pages cite the exact same accepted source, and must
      // supply byte-identical `source_references` entries for it -- a
      // shared reference file is only reused when its content matches.
      const sharedSourceReference = {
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
      };

      function buildProposal(knowledgeId: string, title: string) {
        return {
          ingest_id: INGEST_ID,
          domain_id: domainId,
          section: "concepts",
          page: {
            type: "business-concept",
            title,
            description: "Defines when a support case enters escalation for Tier 2 handling.",
            knowledge_id: knowledgeId,
            owner: "owner@example.com",
            last_reviewed: "2026-07-27",
            tags: ["support", "escalation"],
            related: [],
            sources: [sourceId],
            aliases: [],
          },
          body: `# ${title}\n\nA case is escalated once it exceeds the approved SLA threshold.`,
          evidence: {
            provider_status: "verified",
            warnings: [],
            uncertainties: [],
            duplicate_decisions: [],
          },
          source_references: [sharedSourceReference],
          accepted_snapshots: [{ source_id: sourceId, source_version_id: sourceVersionId }],
        };
      }

      const proposalPathA = path.join(root, "proposal-a.json");
      await writeFile(
        proposalPathA,
        JSON.stringify(buildProposal("support.concept.escalated-case-a", "Escalated case A")),
        "utf8",
      );
      const proposeResultA = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPathA,
        "--workspace",
        root,
      ]);
      expect(proposeResultA.code).toBe(0);
      const proposedA = jsonOutput(proposeResultA);

      const proposalPathB = path.join(root, "proposal-b.json");
      await writeFile(
        proposalPathB,
        JSON.stringify(buildProposal("support.concept.escalated-case-b", "Escalated case B")),
        "utf8",
      );
      const proposeResultB = await invokeCli([
        "ingest-propose",
        "--proposal",
        proposalPathB,
        "--workspace",
        root,
      ]);
      expect(proposeResultB.code).toBe(0);
      const proposedB = jsonOutput(proposeResultB);

      // Both proposals must have resolved to the exact same shared
      // reference file on disk.
      expect((proposedA.reference_paths as string[])[0]).toBe((proposedB.reference_paths as string[])[0]);

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      const validated = jsonOutput(validateResult);
      expect(
        validated.issues.some((issue: any) => issue.code === "orphan-reference"),
      ).toBe(false);
      expect(
        validated.issues.some((issue: any) => issue.code === "orphan-proposed-page"),
      ).toBe(false);
      expect(validated.valid).toBe(true);
      expect(validated.incomplete).toBe(false);
      expect(validateResult.code).toBe(0);
    });
  });

  test("ingest-validate flags orphan report rows and orphan request files with no registry history", async () => {
    await withTempRoot(async (root) => {
      await mkdir(path.join(root, "ingest", "batches", "orphan-batch", "requests"), {
        recursive: true,
      });
      await writeFile(
        path.join(root, "ingest", "batches", "orphan-batch", "report.jsonl"),
        `${JSON.stringify({
          recorded_at: "2026-07-27T13:00:00.000Z",
          source_id: "source:77777777-7777-4777-8777-777777777777",
          source_version_id: "source-version:66666666-6666-4666-8666-666666666666",
          ingest_id: INGEST_ID,
          envelope_path: "ingest/snapshots/does-not-exist/envelope.json",
          snapshot_path: "ingest/snapshots/does-not-exist/converted.md",
          markdown_sha256: "0".repeat(64),
          summary: "Orphan report row with no matching registry history.",
          warnings: [],
          uncertainties: [],
          human_classification: null,
        })}\n`,
        "utf8",
      );
      await writeFile(
        path.join(root, "ingest", "batches", "orphan-batch", "requests", "orphan.json"),
        JSON.stringify({
          source_id: "source:55555555-5555-4555-8555-555555555555",
          source_version_id: "source-version:44444444-4444-4444-8444-444444444444",
          ingest_id: INGEST_ID,
        }),
        "utf8",
      );

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(validated.issues.some((issue: any) => issue.code === "orphan-report")).toBe(true);
      expect(validated.issues.some((issue: any) => issue.code === "orphan-request")).toBe(true);
    });
  });

  test("ingest-validate rejects a review whose knowledge_id attempts to escape the ingest root", async () => {
    await withTempRoot(async (root) => {
      const reviewDir = path.join(root, "ingest", "hand-placed-review");
      await mkdir(reviewDir, { recursive: true });
      await writeFile(
        path.join(reviewDir, "escape-attempt.review.json"),
        JSON.stringify({
          schema_version: "1.0",
          ingest_id: INGEST_ID,
          domain_id: "support-ops",
          section: "concepts",
          knowledge_id: "evil:../../../../outside",
          source_reference_knowledge_ids: [],
          source_version_ids: [],
          duplicate_decisions: [],
          provider_status: "verified",
          warnings: [],
          uncertainties: [],
          owner: "owner@example.com",
          reviewer_group: ["reviewer.a@example.com"],
          proposed_at: "2026-07-27T14:00:00.000Z",
        }),
        "utf8",
      );

      const validateResult = await invokeCli(["ingest-validate", "--source", root]);
      expect(validateResult.code).toBe(1);
      const validated = jsonOutput(validateResult);
      expect(validated.issues.some((issue: any) => issue.code === "path-escape")).toBe(true);
      // Never resolve or read anything outside the ingest root while
      // detecting this -- the check must fail closed on path arithmetic.
      for (const issue of validated.issues) {
        if (typeof issue.path === "string") {
          expect(path.isAbsolute(issue.path) ? issue.path.startsWith(root) : true).toBe(true);
        }
      }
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
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } = prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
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

  test("ingest-cleanup refuses to discard a merely staged (fingerprinted) source version -- active/staged-but-not-yet-terminal conversion state is not cleanable by design (Defect E non-regression)", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "staged-only.md");
      const manifestPath = path.join(root, "batch.yaml");
      await writeFile(sourcePath, "# Staged only\n\nNever finalized.\n", "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_version_id: sourceVersionId, staged_path: stagedPath } = prepared.requests[0];

      // No ingest-finalize has been run yet, so this source version's latest
      // registry status is still "fingerprinted" -- ingest-cleanup must
      // reject discarding it, not silently delete the staged bytes an
      // in-flight conversion could still be reading.
      const cleanupResult = await invokeCli([
        "ingest-cleanup",
        "--ingest-id",
        INGEST_ID,
        "--source-version",
        sourceVersionId,
        "--workspace",
        root,
      ]);
      expect(cleanupResult.code).toBe(1);
      expect(cleanupResult.stdout).toEqual([]);
      expect(cleanupResult.stderr).toHaveLength(1);
      const parsed = JSON.parse(cleanupResult.stderr[0]);
      expect(parsed.error.message).toContain("fingerprinted");
      expect(parsed.error.message).toContain("discarded");

      // The staged bytes must still be there -- the rejected cleanup must
      // never have reached the point of deleting anything.
      await assertExists(stagedPath);
    });
  });

  test("ingest-finalize is retry-safe: an invalid submission after converting can be corrected without a duplicate converting event", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "retry-notes.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Retry notes\n\nEvidence that must survive a corrected retry.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, staged_path: stagedPath, envelope_path: envelopePath } =
        prepared.requests[0];

      // First attempt: the submission points at the correct, declared
      // markdown path, but Copilot has not actually written anything there
      // yet. This must fail *after* the source version has already legally
      // advanced to "converting" (validation failures are discovered only
      // once the coordinator has durably recorded that conversion began),
      // not before.
      const missingMarkdownPath = path.join(path.dirname(envelopePath), "converted.md");
      const badSubmissionPath = path.join(root, "submission-bad.json");
      await writeFile(
        badSubmissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: missingMarkdownPath,
          summary: "Placeholder summary long enough to satisfy the schema length minimum.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );

      const firstAttempt = await invokeCli([
        "ingest-finalize",
        "--submission",
        badSubmissionPath,
        "--workspace",
        root,
      ]);
      expect(firstAttempt.code).toBe(1);

      const convertingAfterFirst = await eventsFor(root, sourceVersionId, "converting");
      expect(convertingAfterFirst).toHaveLength(1);
      const convertedAfterFirst = await eventsFor(root, sourceVersionId, "converted");
      expect(convertedAfterFirst).toHaveLength(0);
      await assertExists(stagedPath);

      // Second, corrected attempt: same source version, now with real
      // markdown content written to the same declared path. The prior
      // "converting" event must be reused, not duplicated, and this must
      // succeed.
      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const goodSubmissionPath = path.join(root, "submission-good.json");
      await writeFile(
        goodSubmissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Corrected retry submission describing retained evidence after a bad first pass.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );

      const secondAttempt = await invokeCli([
        "ingest-finalize",
        "--submission",
        goodSubmissionPath,
        "--workspace",
        root,
      ]);
      expect(secondAttempt.code).toBe(0);
      const finalized = jsonOutput(secondAttempt);
      expect(finalized.issues).toEqual([]);
      await assertExists(finalized.envelope_path);
      await assertExists(finalized.snapshot_path);
      await assertMissing(stagedPath);

      const convertingAfterSecond = await eventsFor(root, sourceVersionId, "converting");
      expect(convertingAfterSecond).toHaveLength(1);
      const convertedAfterSecond = await eventsFor(root, sourceVersionId, "converted");
      expect(convertedAfterSecond).toHaveLength(1);
    });
  });

  test("ingest-finalize rejects a replay against an already-converted source version before any write", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "replay-notes.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# Replay notes\n\nEvidence that must not be duplicated by a replay.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
        prepared.requests[0];

      const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
      const submissionPath = path.join(root, "submission-replay.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: convertedPath,
          summary: "Original submission describing evidence a replay must not duplicate.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );

      const firstAttempt = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionPath,
        "--workspace",
        root,
      ]);
      expect(firstAttempt.code).toBe(0);

      const replayAttempt = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionPath,
        "--workspace",
        root,
      ]);
      expect(replayAttempt.code).toBe(1);

      const convertedEvents = await eventsFor(root, sourceVersionId, "converted");
      expect(convertedEvents).toHaveLength(1);
      const convertingEvents = await eventsFor(root, sourceVersionId, "converting");
      expect(convertingEvents).toHaveLength(1);
    });
  });

  test("ingest-finalize --terminal-failure marks a source version failed without attempting conversion, and it is then cleanable", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "unavailable-notes.md");
      const manifestPath = path.join(root, "batch.yaml");
      await writeFile(
        sourcePath,
        "# Unavailable\n\nContent later found to be permanently unusable.\n",
        "utf8",
      );
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, staged_path: stagedPath } =
        prepared.requests[0];
      // This is the retained staged copy of the source that a permanently
      // failed conversion leaves behind on disk -- the "failed retained
      // staging" bytes cleanup coverage exercises below.
      await assertExists(stagedPath);

      // A submission is still required (it identifies the source version),
      // but its markdown never needs to exist for a terminal-failure call --
      // conversion itself is never attempted on this path.
      const submissionPath = path.join(root, "submission-terminal.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: path.join(root, "does-not-exist.md"),
          summary: "Placeholder summary long enough to satisfy the schema length minimum here too.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );

      const failResult = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionPath,
        "--workspace",
        root,
        "--terminal-failure",
        "Upstream source was permanently removed and can never be resubmitted.",
      ]);
      expect(failResult.code).toBe(0);
      const failed = jsonOutput(failResult);
      expect(failed.status).toBe("failed");
      expect(failed.source_id).toBe(sourceId);
      expect(failed.source_version_id).toBe(sourceVersionId);

      const failedEvents = await eventsFor(root, sourceVersionId, "failed");
      expect(failedEvents).toHaveLength(1);
      const convertingEvents = await eventsFor(root, sourceVersionId, "converting");
      expect(convertingEvents).toHaveLength(0);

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
      expect(jsonOutput(cleanupResult).status).toBe("discarded");
      await assertMissing(stagedPath);
    });
  });

  test("ingest-finalize rejects a submission whose markdown_path points outside the request-declared conversion output, before any durable state changes", async () => {
    await withTempRoot(async (root) => {
      const sourcePath = path.join(root, "external-path-notes.md");
      const manifestPath = path.join(root, "batch.yaml");
      const markdownBody = "# External path notes\n\nEvidence that must not be read from an undeclared path.\n";
      await writeFile(sourcePath, markdownBody, "utf8");
      await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

      const prepared = jsonOutput(
        await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
      );
      const { source_id: sourceId, source_version_id: sourceVersionId, staged_path: stagedPath } =
        prepared.requests[0];

      // An attacker- or mistake-controlled markdown_path pointing at an
      // arbitrary external file this batch never declared as its output --
      // not the request's reserved `ingest/snapshots/.../converted.md`.
      const externalPath = path.join(root, "external-secret.md");
      await writeFile(externalPath, "# Not the declared conversion output\n\nThis must never be read.\n", "utf8");

      const submissionPath = path.join(root, "submission-external.json");
      await writeFile(
        submissionPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: externalPath,
          summary: "Submission whose markdown_path deliberately does not match the declared output.",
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
      expect(finalizeResult.code).toBe(1);
      const stderrJoined = finalizeResult.stderr.join("\n");
      expect(stderrJoined).toContain("markdown_path");

      // Fail-closed: zero durable conversion state -- the source version must
      // still be exactly "fingerprinted" (never advanced to "converting"),
      // and the staged binary must be untouched.
      const convertingEvents = await eventsFor(root, sourceVersionId, "converting");
      expect(convertingEvents).toHaveLength(0);
      const convertedEvents = await eventsFor(root, sourceVersionId, "converted");
      expect(convertedEvents).toHaveLength(0);
      await assertExists(stagedPath);

      // Also reject a traversal-style markdown_path that resolves outside the
      // workspace entirely, using the exact same fail-closed comparison.
      const traversalPath = path.join(root, "..", "outside-workspace.md");
      const submissionTraversalPath = path.join(root, "submission-traversal.json");
      await writeFile(
        submissionTraversalPath,
        JSON.stringify({
          source_id: sourceId,
          source_version_id: sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: traversalPath,
          summary: "Submission whose markdown_path attempts to traverse outside the workspace.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        }),
        "utf8",
      );
      const traversalResult = await invokeCli([
        "ingest-finalize",
        "--submission",
        submissionTraversalPath,
        "--workspace",
        root,
      ]);
      expect(traversalResult.code).toBe(1);
      expect(await eventsFor(root, sourceVersionId, "converting")).toHaveLength(0);
    });
  });

  describe("registry-authoritative recovery for fingerprinted versions (final review finding #1)", () => {
    test("a second ingest-prepare for the same ingest_id merges into the aggregate manifest rather than replacing earlier durable requests", async () => {
      await withTempRoot(async (root) => {
        const fileA = path.join(root, "first.md");
        const fileB = path.join(root, "second.md");
        await writeFile(fileA, "# First\n\nStaged by the first ingest-prepare call.", "utf8");
        await writeFile(fileB, "# Second\n\nStaged by a later ingest-prepare call, same ingest_id.", "utf8");

        const firstManifestPath = path.join(root, "batch-first.yaml");
        await writeFile(firstManifestPath, manifestYaml(fileA), "utf8");
        const firstPrepared = jsonOutput(
          await invokeCli(["ingest-prepare", "--manifest", firstManifestPath, "--workspace", root]),
        );
        expect(firstPrepared.requests).toHaveLength(1);
        const requestA = firstPrepared.requests[0];

        const secondManifestPath = path.join(root, "batch-second.yaml");
        await writeFile(secondManifestPath, manifestYaml(fileB), "utf8");
        const secondPrepared = jsonOutput(
          await invokeCli(["ingest-prepare", "--manifest", secondManifestPath, "--workspace", root]),
        );
        expect(secondPrepared.requests).toHaveLength(1);
        const requestB = secondPrepared.requests[0];

        // Both source versions are still fingerprinted registry evidence,
        // and ingest-finalize must be able to recover and finalize *both* --
        // the first one's evidence must not have vanished from recovery
        // just because a second ingest-prepare call ran against the same
        // ingest_id afterward.
        for (const [request, body] of [
          [requestA, "# First\n\nStaged by the first ingest-prepare call."],
          [requestB, "# Second\n\nStaged by a later ingest-prepare call, same ingest_id."],
        ] as const) {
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
              summary: "Evidence proving same-ingest-id retry recovery keeps every prior request.",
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
        }

        expect(await eventsFor(root, requestA.source_version_id, "converted")).toHaveLength(1);
        expect(await eventsFor(root, requestB.source_version_id, "converted")).toHaveLength(1);
      });
    });

    test("ingest-finalize recovers a fingerprinted source version's ConversionRequest when the aggregate manifest.yaml has been deleted", async () => {
      await withTempRoot(async (root) => {
        const sourcePath = path.join(root, "manifest-lost.md");
        const manifestPath = path.join(root, "batch.yaml");
        const markdownBody = "# Manifest lost\n\nMust still finalize from the per-version request file alone.\n";
        await writeFile(sourcePath, markdownBody, "utf8");
        await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

        const prepared = jsonOutput(
          await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
        );
        const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
          prepared.requests[0];

        // Simulate a crash/loss of the aggregate manifest: delete it
        // entirely. The per-version request JSON prepare() wrote must be
        // enough on its own to recover.
        const aggregateManifestPath = path.join(root, "ingest", "batches", INGEST_ID.split(":")[1], "manifest.yaml");
        await assertExists(aggregateManifestPath);
        await rm(aggregateManifestPath, { force: true });
        await assertMissing(aggregateManifestPath);

        const convertedPath = await writeDeclaredMarkdown(envelopePath, markdownBody);
        const submissionPath = path.join(root, "submission.json");
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: sourceId,
            source_version_id: sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: convertedPath,
            summary: "Evidence proving finalize recovers from the request file when the manifest is missing.",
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
        expect(await eventsFor(root, sourceVersionId, "converted")).toHaveLength(1);
      });
    });

    test("ingest-finalize --terminal-failure recovers and records a legal terminal failure from registry evidence alone when the aggregate manifest.yaml has been deleted", async () => {
      await withTempRoot(async (root) => {
        const sourcePath = path.join(root, "manifest-lost-terminal.md");
        const manifestPath = path.join(root, "batch.yaml");
        await writeFile(sourcePath, "# Manifest lost, terminal failure\n\nUpstream later found unusable.\n", "utf8");
        await writeFile(manifestPath, manifestYaml(sourcePath), "utf8");

        const prepared = jsonOutput(
          await invokeCli(["ingest-prepare", "--manifest", manifestPath, "--workspace", root]),
        );
        const { source_id: sourceId, source_version_id: sourceVersionId, staged_path: stagedPath } =
          prepared.requests[0];

        const aggregateManifestPath = path.join(root, "ingest", "batches", INGEST_ID.split(":")[1], "manifest.yaml");
        await assertExists(aggregateManifestPath);
        await rm(aggregateManifestPath, { force: true });
        await assertMissing(aggregateManifestPath);

        // Also remove the per-version request file, so this exercises pure
        // registry-only recovery of ingest_id -- the strictest form of "even
        // without the aggregate manifest" this finding requires.
        const requestJsonPath = path.join(
          root,
          "ingest",
          "batches",
          INGEST_ID.split(":")[1],
          "requests",
          `${sourceVersionId.split(":")[1]}.json`,
        );
        await assertExists(requestJsonPath);
        await rm(requestJsonPath, { force: true });

        const submissionPath = path.join(root, "submission-terminal.json");
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: sourceId,
            source_version_id: sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: path.join(root, "does-not-exist.md"),
            summary: "Placeholder summary long enough to satisfy the schema length minimum here too.",
            warnings: [],
            uncertainties: [],
            image_analysis: null,
          }),
          "utf8",
        );

        const failResult = await invokeCli([
          "ingest-finalize",
          "--submission",
          submissionPath,
          "--workspace",
          root,
          "--terminal-failure",
          "Upstream source was permanently removed and can never be resubmitted.",
        ]);
        expect(failResult.code).toBe(0);
        const failed = jsonOutput(failResult);
        expect(failed.status).toBe("failed");

        const failedEvents = await eventsFor(root, sourceVersionId, "failed");
        expect(failedEvents).toHaveLength(1);

        // The now-failed source version must still be legally cleanable --
        // proving the recovered ingest_id was correct (ingest-cleanup
        // requires an explicit, matching --ingest-id).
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
        expect(jsonOutput(cleanupResult).status).toBe("discarded");
        await assertMissing(stagedPath);
      });
    });
  });

  describe("provider manifest support (Defect B)", () => {
    test("fails closed for an https source with no matching provider_config, never touching fetch or auth", async () => {
      await withTempRoot(async (root) => {
        const manifestPath = path.join(root, "batch.yaml");
        await writeFile(
          manifestPath,
          [
            'schema_version: "1.0"',
            `ingest_id: ${INGEST_ID}`,
            "created_at: 2026-07-27T10:00:00.000Z",
            "sources:",
            "  - locator:",
            "      kind: https",
            "      url: https://knowledge.example.com/report.pdf",
          ].join("\n"),
          "utf8",
        );

        let fetchCalls = 0;
        let tokenCalls = 0;
        const result = await invokeCliWithDeps(
          ["ingest-prepare", "--manifest", manifestPath, "--workspace", root],
          {
            fetchImpl: (async () => {
              fetchCalls += 1;
              return new Response("blocked");
            }) as CliDependencies["fetchImpl"],
            adoTokenProvider: async () => {
              tokenCalls += 1;
              return "unused-token";
            },
          },
        );

        expect(result.code).toBe(0);
        const prepared = jsonOutput(result);
        expect(prepared.requests).toHaveLength(0);
        expect(prepared.failures).toHaveLength(1);
        expect(prepared.failures[0].message).toContain(
          'No ingest provider is configured for locator kind "https"',
        );
        expect(fetchCalls).toBe(0);
        expect(tokenCalls).toBe(0);
      });
    });

    test("a manifest with no provider_config key still stages and finalizes a local source (backward compatible)", async () => {
      await withTempRoot(async (root) => {
        const sourcePath = path.join(root, "note.md");
        const manifestPath = path.join(root, "batch.yaml");
        const markdownBody = "# Note\n\nBackward-compatible local manifest without provider_config.\n";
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
        expect(prepared.failures).toHaveLength(0);
        expect(prepared.requests).toHaveLength(1);
      });
    });

    test("stages and finalizes an HTTPS source through an injected fetch, with real provider identity (not hardcoded local) in finalize metadata", async () => {
      await withTempRoot(async (root) => {
        const manifestPath = path.join(root, "batch.yaml");
        await writeFile(
          manifestPath,
          [
            'schema_version: "1.0"',
            `ingest_id: ${INGEST_ID}`,
            "created_at: 2026-07-27T10:00:00.000Z",
            "provider_config:",
            "  https:",
            "    allowed_hosts:",
            "      - knowledge.example.com",
            "sources:",
            "  - locator:",
            "      kind: https",
            "      url: https://knowledge.example.com/report.pdf",
          ].join("\n"),
          "utf8",
        );

        const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 0x20)]);
        let fetchCalls = 0;
        const fetchImpl = (async (input: string | URL | Request) => {
          fetchCalls += 1;
          expect(input.toString()).toBe("https://knowledge.example.com/report.pdf");
          return new Response(pdfBytes, {
            status: 200,
            headers: {
              "content-length": String(pdfBytes.length),
              "content-type": "application/pdf",
              etag: '"https-etag-1"',
              "last-modified": "Wed, 21 Oct 2020 07:28:00 GMT",
            },
          });
        }) as CliDependencies["fetchImpl"];

        const prepareResult = await invokeCliWithDeps(
          ["ingest-prepare", "--manifest", manifestPath, "--workspace", root],
          {
            fetchImpl,
            adoTokenProvider: async () => {
              throw new Error("adoTokenProvider must not be called for an https source");
            },
          },
        );
        expect(prepareResult.code).toBe(0);
        const prepared = jsonOutput(prepareResult);
        expect(prepared.failures).toHaveLength(0);
        expect(prepared.requests).toHaveLength(1);
        expect(fetchCalls).toBe(1);
        const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
          prepared.requests[0];

        const convertedPath = await writeDeclaredMarkdown(
          envelopePath,
          "# Report\n\n## Page 1\n\nConverted body from an HTTPS source.\n",
        );
        const submissionPath = path.join(root, "submission.json");
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: sourceId,
            source_version_id: sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: convertedPath,
            summary: "Converted HTTPS report body describing the staged provider identity.",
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

        const envelope = JSON.parse(await readFile(finalized.envelope_path, "utf8"));
        expect(envelope.provider.kind).toBe("https");
        expect(envelope.provider.original_locator).toBe("https://knowledge.example.com/report.pdf");
        expect(envelope.provider.canonical_locator).toBe("https://knowledge.example.com/report.pdf");
        expect(envelope.provider.etag).toBe('"https-etag-1"');
        expect(envelope.provider.last_modified).toBe("Wed, 21 Oct 2020 07:28:00 GMT");
        expect(envelope.provider.provider_item_id).toBeNull();
        expect(envelope.provider.repository).toBeNull();
        expect(envelope.provider.ref_or_commit).toBeNull();
        expect(envelope.provider.git_object_id).toBeNull();
      });
    });

    test("stages and finalizes an Azure DevOps Git source through an injected fetch/token, with repository and ref propagated to finalize metadata", async () => {
      await withTempRoot(async (root) => {
        const manifestPath = path.join(root, "batch.yaml");
        await writeFile(
          manifestPath,
          [
            'schema_version: "1.0"',
            `ingest_id: ${INGEST_ID}`,
            "created_at: 2026-07-27T10:00:00.000Z",
            "provider_config:",
            "  azure_devops:",
            "    allowed_repositories:",
            "      - organization: contoso",
            "        project: KnowledgeBase",
            "        repository: docs",
            "        allowed_paths:",
            "          - handbook/**",
            "sources:",
            "  - locator:",
            "      kind: azure_devops_git",
            "      organization: contoso",
            "      project: KnowledgeBase",
            "      repository: docs",
            "      path: /handbook/policy.pdf",
            "      ref: main",
          ].join("\n"),
          "utf8",
        );

        const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 0x20)]);
        let fetchCalls = 0;
        let tokenCalls = 0;
        const fetchImpl = (async () => {
          fetchCalls += 1;
          return new Response(pdfBytes, {
            status: 200,
            headers: {
              "content-length": String(pdfBytes.length),
              etag: '"ado-etag-1"',
              "last-modified": "Wed, 21 Oct 2020 07:28:00 GMT",
            },
          });
        }) as CliDependencies["fetchImpl"];

        const prepareResult = await invokeCliWithDeps(
          ["ingest-prepare", "--manifest", manifestPath, "--workspace", root],
          {
            fetchImpl,
            adoTokenProvider: async () => {
              tokenCalls += 1;
              return "fake-ado-token";
            },
          },
        );
        expect(prepareResult.code).toBe(0);
        const prepared = jsonOutput(prepareResult);
        expect(prepared.failures).toHaveLength(0);
        expect(prepared.requests).toHaveLength(1);
        expect(fetchCalls).toBe(1);
        expect(tokenCalls).toBe(1);
        const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
          prepared.requests[0];

        const convertedPath = await writeDeclaredMarkdown(
          envelopePath,
          "# Policy\n\n## Page 1\n\nConverted body from an Azure DevOps Git source.\n",
        );
        const submissionPath = path.join(root, "submission.json");
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: sourceId,
            source_version_id: sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: convertedPath,
            summary: "Converted Azure DevOps Git policy body describing repository provenance.",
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

        const envelope = JSON.parse(await readFile(finalized.envelope_path, "utf8"));
        expect(envelope.provider.kind).toBe("azure_devops_git");
        expect(envelope.provider.repository).toBe("docs");
        expect(envelope.provider.ref_or_commit).toBe("main");
        expect(envelope.provider.etag).toBe('"ado-etag-1"');
        expect(envelope.provider.last_modified).toBe("Wed, 21 Oct 2020 07:28:00 GMT");
        expect(envelope.provider.provider_item_id).toBeNull();
        expect(envelope.provider.git_object_id).toBeNull();
        expect(envelope.provider.canonical_locator).toContain("contoso");
        expect(envelope.provider.canonical_locator).toContain("docs");
        expect(envelope.provider.canonical_locator).toContain("handbook/policy.pdf");
      });
    });

    test("stages and finalizes an Azure DevOps Wiki source using the same provider_config.azure_devops section", async () => {
      await withTempRoot(async (root) => {
        const manifestPath = path.join(root, "batch.yaml");
        await writeFile(
          manifestPath,
          [
            'schema_version: "1.0"',
            `ingest_id: ${INGEST_ID}`,
            "created_at: 2026-07-27T10:00:00.000Z",
            "provider_config:",
            "  azure_devops:",
            "    allowed_repositories:",
            "      - organization: contoso",
            "        project: KnowledgeBase",
            "        repository: docs.wiki",
            "        allowed_paths:",
            "          - handbook/**",
            "sources:",
            "  - locator:",
            "      kind: azure_devops_wiki",
            "      organization: contoso",
            "      project: KnowledgeBase",
            "      repository: docs.wiki",
            "      path: /handbook/policy.md",
            "      ref: wikiMaster",
          ].join("\n"),
          "utf8",
        );

        const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 0x20)]);
        let fetchCalls = 0;
        let tokenCalls = 0;
        const fetchImpl = (async () => {
          fetchCalls += 1;
          return new Response(pdfBytes, {
            status: 200,
            headers: { "content-length": String(pdfBytes.length) },
          });
        }) as CliDependencies["fetchImpl"];

        const prepareResult = await invokeCliWithDeps(
          ["ingest-prepare", "--manifest", manifestPath, "--workspace", root],
          {
            fetchImpl,
            adoTokenProvider: async () => {
              tokenCalls += 1;
              return "fake-ado-token";
            },
          },
        );
        expect(prepareResult.code).toBe(0);
        const prepared = jsonOutput(prepareResult);
        expect(prepared.failures).toHaveLength(0);
        expect(prepared.requests).toHaveLength(1);
        expect(fetchCalls).toBe(1);
        expect(tokenCalls).toBe(1);
        const { source_id: sourceId, source_version_id: sourceVersionId, envelope_path: envelopePath } =
          prepared.requests[0];

        const convertedPath = await writeDeclaredMarkdown(
          envelopePath,
          "# Policy\n\nConverted body from an Azure DevOps Wiki source.\n",
        );
        const submissionPath = path.join(root, "submission.json");
        await writeFile(
          submissionPath,
          JSON.stringify({
            source_id: sourceId,
            source_version_id: sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: convertedPath,
            summary: "Converted Azure DevOps Wiki policy body describing repository provenance.",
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

        const envelope = JSON.parse(await readFile(finalized.envelope_path, "utf8"));
        expect(envelope.provider.kind).toBe("azure_devops_wiki");
        expect(envelope.provider.repository).toBe("docs.wiki");
        expect(envelope.provider.ref_or_commit).toBe("wikiMaster");
      });
    });
  });

  describe("structured stderr errors (Defect E)", () => {
    test("a fatal CLI error is a single stderr line that is exactly {error:{code,message}} JSON, never plain text or a stack", async () => {
      const result = await invokeCli(["ingest-validate"]);
      expect(result.code).toBe(1);
      expect(result.stdout).toEqual([]);
      expect(result.stderr).toHaveLength(1);

      const parsed = JSON.parse(result.stderr[0]);
      expect(Object.keys(parsed)).toEqual(["error"]);
      expect(Object.keys(parsed.error).sort()).toEqual(["code", "message"]);
      expect(typeof parsed.error.code).toBe("string");
      expect(parsed.error.code.length).toBeGreaterThan(0);
      expect(parsed.error.message).toContain("ingest-validate requires --source");

      // Never plain text, and never a raw stack trace.
      expect(result.stderr[0].startsWith("{")).toBe(true);
      expect(result.stderr[0]).not.toContain("\n    at ");
    });

    test("an invalid ingest-finalize submission JSON file still fails with a single structured stderr JSON object", async () => {
      await withTempRoot(async (root) => {
        const submissionPath = path.join(root, "submission.json");
        await writeFile(submissionPath, "{ not valid json", "utf8");

        const result = await invokeCli([
          "ingest-finalize",
          "--submission",
          submissionPath,
          "--workspace",
          root,
        ]);
        expect(result.code).toBe(1);
        expect(result.stdout).toEqual([]);
        expect(result.stderr).toHaveLength(1);

        const parsed = JSON.parse(result.stderr[0]);
        expect(Object.keys(parsed)).toEqual(["error"]);
        expect(Object.keys(parsed.error).sort()).toEqual(["code", "message"]);
        expect(typeof parsed.error.code).toBe("string");
        expect(typeof parsed.error.message).toBe("string");
      });
    });
  });
});
