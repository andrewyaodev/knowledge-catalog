import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  finalizeConversionSubmission,
  validateConversionContent,
  writeConversionRequest,
  ConversionValidationError,
} from "../src/ingest/conversion.js";
import { sourceEnvelopeSchema } from "../src/ingest/contracts.js";
import { IngestBatchCoordinator } from "../src/ingest/batch.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";
import { hashText } from "../src/ingest/fingerprints.js";

const FIXTURES_ROOT = path.join(__dirname, "fixtures", "ingest");

async function readFixture(name: string): Promise<string> {
  return readFile(path.join(FIXTURES_ROOT, name), "utf8");
}

describe("validateConversionContent", () => {
  test("requires image relationships and uncertainty accounting", () => {
    const issues = validateConversionContent(
      "image/png",
      "# Support flow\n\n## Visible text\n\nIntake\n\n## Narrative\n\nA case starts at intake.",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted-flow.md",
        summary: "A support flow diagram converted from a PNG screenshot of the intake process.",
        warnings: [],
        uncertainties: [],
        image_analysis: {
          visible_text: ["Intake"],
          nodes: ["Intake"],
          connections: [],
          groups: [],
        },
      },
    );

    expect(issues.map((issue) => issue.code)).toContain("image_uncertainty_missing");
  });

  test("blocks unsafe extracted content before Git persistence", () => {
    const issues = validateConversionContent("text/markdown", `# Secret\n\npassword=${"x".repeat(20)}`, {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted-policy.md",
      summary: "A policy document converted from a Word document describing escalation rules.",
      warnings: [],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.some((issue) => issue.code === "unsafe_password")).toBe(true);
  });

  test("accepts a fully compliant image conversion with relationships and uncertainty accounted for", async () => {
    const markdown = await readFixture("converted-flow.md");
    const issues = validateConversionContent("image/png", markdown, {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted-flow.md",
      summary: "A support-flow diagram converted from a PNG screenshot showing intake, triage, and resolution.",
      warnings: [],
      uncertainties: [
        'The relationship between "Triage" and "Resolution" is inferred from arrow direction.',
      ],
      image_analysis: {
        visible_text: ["Intake", "Triage", "Resolution"],
        nodes: ["Intake", "Triage", "Resolution"],
        connections: [
          { from: "Intake", to: "Triage", label: null },
          { from: "Triage", to: "Resolution", label: null },
        ],
        groups: [],
      },
    });

    expect(issues.filter((issue) => issue.severity === "error")).toHaveLength(0);
  });

  test("requires a page boundary marker for PDF conversions", () => {
    const issues = validateConversionContent("application/pdf", "# Title\n\nBody text with no page markers.", {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted.md",
      summary: "A PDF converted to Markdown without any page boundary markers present.",
      warnings: [],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.map((issue) => issue.code)).toContain("missing_page_boundary");
  });

  test("accepts a PDF conversion that carries explicit page boundary markers", () => {
    const issues = validateConversionContent(
      "application/pdf",
      "# Title\n\n## Page 1\n\nBody text.\n\n## Page 2\n\nMore body text.",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "A PDF converted to Markdown with explicit page boundary markers on every page.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).not.toContain("missing_page_boundary");
  });

  test("requires a slide boundary marker for PPTX conversions", () => {
    const issues = validateConversionContent(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "# Deck\n\nBody text with no slide markers.",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "A PPTX converted to Markdown without any slide boundary markers present.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).toContain("missing_slide_boundary");
  });

  test("requires a sheet boundary marker for XLSX conversions", () => {
    const issues = validateConversionContent(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "# Workbook\n\nBody text with no sheet markers.",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "An XLSX converted to Markdown without any sheet boundary markers present.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).toContain("missing_sheet_boundary");
  });

  test("requires a truncation notice when a table exceeds the configured row threshold", () => {
    const header = "| Col A | Col B |\n| --- | --- |\n";
    const rows = Array.from({ length: 210 }, (_, index) => `| r${index} | v${index} |`).join("\n");
    const markdown = `# Workbook\n\n## Sheet Data\n\n${header}${rows}\n`;

    const issues = validateConversionContent(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      markdown,
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "An XLSX sheet converted to Markdown as an oversized table with no truncation notice.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).toContain("table_truncation_missing");
  });

  test("accepts an oversized table when an explicit truncation notice is present", () => {
    const header = "| Col A | Col B |\n| --- | --- |\n";
    const rows = Array.from({ length: 210 }, (_, index) => `| r${index} | v${index} |`).join("\n");
    const markdown = `# Workbook\n\n## Sheet Data\n\n${header}${rows}\n\nRows truncated after 200 for brevity.\n`;

    const issues = validateConversionContent(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      markdown,
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "An XLSX sheet converted to Markdown as an oversized table with an explicit truncation notice.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).not.toContain("table_truncation_missing");
  });

  test("rejects scripts and active HTML embedded in converted Markdown", () => {
    const issues = validateConversionContent(
      "text/html",
      "# Title\n\nSome text.\n\n<script>alert(1)</script>",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted.md",
        summary: "An HTML page converted to Markdown that still embeds an active script tag.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );

    expect(issues.map((issue) => issue.code)).toContain("active_content_forbidden");
  });

  test("rejects a submission accompanied by a source-unreadable warning", () => {
    const issues = validateConversionContent("application/pdf", "# Title\n\n## Page 1\n\nBody text.", {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted.md",
      summary: "A PDF that could not be fully read because of password protection on part of the file.",
      warnings: ["The source file appears to be encrypted and could not be fully read."],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.map((issue) => issue.code)).toContain("source_unreadable");
  });

  test("requires at least one heading in non-empty Markdown", () => {
    const issues = validateConversionContent("text/plain", "Just plain text, no heading anywhere.", {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted.md",
      summary: "A plain text file converted to Markdown but missing any heading structure at all.",
      warnings: [],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.map((issue) => issue.code)).toContain("markdown_missing_heading");
  });

  test("rejects empty Markdown outright", () => {
    const issues = validateConversionContent("text/plain", "", {
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted.md",
      summary: "An attempted conversion that produced no Markdown content whatsoever from the source.",
      warnings: [],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.map((issue) => issue.code)).toContain("markdown_empty");
  });

  test("reports an invalid submission shape distinctly from content issues", () => {
    const issues = validateConversionContent("text/markdown", "# Title\n\nBody text.", {
      source_id: "not-a-valid-id",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: "converted.md",
      summary: "too short",
      warnings: [],
      uncertainties: [],
      image_analysis: null,
    });

    expect(issues.map((issue) => issue.code)).toContain("submission_schema_invalid");
  });
});

describe("writeConversionRequest", () => {
  test("writes a durable, atomic Copilot conversion request descriptor", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-conversion-request-"));
    try {
      const ingestId = "ingest:44444444-4444-4444-8444-444444444444";
      const sourceId = "source:11111111-1111-4111-8111-111111111111";
      const sourceVersionId = "source-version:22222222-2222-4222-8222-222222222222";
      const stagedPath = path.join(root, "staged.pdf");
      const envelopePath = path.join(root, "ingest", "snapshots", "111111111111", "envelope.json");

      const requestPath = await writeConversionRequest({
        root,
        request: {
          ingestId,
          sourceId,
          sourceVersionId,
          stagedPath,
          envelopePath,
          requestedFormat: "application/pdf",
        },
        copilotProduct: "github-copilot",
      });

      await expect(access(requestPath)).resolves.toBeNull();
      const parsed = JSON.parse(await readFile(requestPath, "utf8")) as {
        schema_version: string;
        ingest_id: string;
        source_id: string;
        source_version_id: string;
        staged_path: string;
        mime_type: string;
        required_sections: string[];
        copilot_product: string;
        instructions: string[];
        output: { markdown_path: string; submission_path: string };
      };

      expect(parsed.schema_version).toBe("1.0");
      expect(parsed.ingest_id).toBe(ingestId);
      expect(parsed.source_id).toBe(sourceId);
      expect(parsed.source_version_id).toBe(sourceVersionId);
      expect(parsed.staged_path).toBe(stagedPath);
      expect(parsed.mime_type).toBe("application/pdf");
      expect(parsed.required_sections).toContain("## Page <n>");
      expect(parsed.copilot_product).toBe("github-copilot");
      expect(parsed.instructions.some((line) => /only the selected copilot product/i.test(line))).toBe(true);
      expect(parsed.instructions.some((line) => /do not invent|never invent/i.test(line))).toBe(true);
      expect(parsed.output.markdown_path).toBe(path.join(path.dirname(envelopePath), "converted.md"));
      expect(parsed.output.submission_path).toBe(path.join(path.dirname(envelopePath), "submission.json"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("finalizeConversionSubmission", () => {
  async function setUpPreparedRequest(root: string, sourceFileName: string, sourceMarkdown: string) {
    const sourcePath = path.join(root, sourceFileName);
    await writeFile(sourcePath, sourceMarkdown, "utf8");
    const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
    const coordinator = IngestBatchCoordinator.localOnly(root, registry);
    const prepared = await coordinator.prepare({
      schema_version: "1.0",
      ingest_id: `ingest:${randomUUID()}`,
      created_at: "2026-07-27T10:00:00.000Z",
      sources: [{ locator: { kind: "local", path: sourcePath } }],
    });
    expect(prepared.requests).toHaveLength(1);
    const request = prepared.requests[0]!;
    await coordinator.markConverting({
      sourceId: request.sourceId,
      sourceVersionId: request.sourceVersionId,
      ingestId: request.ingestId,
      fromStatus: "fingerprinted",
    });
    return { coordinator, request, sourcePath };
  }

  test("writes durable snapshot/envelope evidence, verifies hashes, and deletes the staged binary", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-conversion-finalize-"));
    try {
      const { coordinator, request } = await setUpPreparedRequest(root, "policy.md", "# Original policy\n\nBody.");
      const markdown = await readFixture("converted-policy.md");

      const result = await finalizeConversionSubmission({
        root,
        coordinator,
        request,
        markdown,
        provider: {
          kind: "local",
          originalLocator: path.join(root, "policy.md"),
          canonicalLocator: path.join(root, "policy.md"),
          providerItemId: null,
          repository: null,
          refOrCommit: null,
          gitObjectId: null,
          etag: null,
          lastModified: null,
        },
        source: {
          title: "policy.md",
          mimeType: "text/markdown",
          extension: ".md",
          byteSize: Buffer.byteLength("# Original policy\n\nBody.", "utf8"),
          sourceDate: null,
          retrievedAt: "2026-07-27T10:00:00.000Z",
          rawSha256: "a".repeat(64),
        },
        submission: {
          source_id: request.sourceId,
          source_version_id: request.sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: "converted-policy.md",
          summary: "An escalation policy converted from a Word document into governed Markdown evidence.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        },
        conversionReport: { sourceVersionIds: [request.sourceVersionId] },
      });

      expect(result.event.to_status).toBe("converted");

      const envelopeOnDisk = JSON.parse(await readFile(request.envelopePath, "utf8"));
      const parsedEnvelope = sourceEnvelopeSchema.parse(envelopeOnDisk);
      expect(parsedEnvelope.conversion.markdown_sha256).toBe(hashText(markdown));

      const snapshotOnDisk = await readFile(result.snapshotPath, "utf8");
      expect(snapshotOnDisk).toBe(markdown);

      await expect(access(request.stagedPath)).rejects.toThrow();

      const reportOnDisk = await readFile(result.reportPath, "utf8");
      expect(reportOnDisk).toContain(request.sourceVersionId);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("fails closed and never persists Git evidence when the submission contains unsafe content", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-conversion-finalize-unsafe-"));
    try {
      const { coordinator, request } = await setUpPreparedRequest(root, "secret.md", "# Original secret\n\nBody.");
      const markdown = `# Secret\n\npassword=${"x".repeat(20)}`;

      await expect(
        finalizeConversionSubmission({
          root,
          coordinator,
          request,
          markdown,
          provider: {
            kind: "local",
            originalLocator: path.join(root, "secret.md"),
            canonicalLocator: path.join(root, "secret.md"),
            providerItemId: null,
            repository: null,
            refOrCommit: null,
            gitObjectId: null,
            etag: null,
            lastModified: null,
          },
          source: {
            title: "secret.md",
            mimeType: "text/markdown",
            extension: ".md",
            byteSize: Buffer.byteLength("# Original secret\n\nBody.", "utf8"),
            sourceDate: null,
            retrievedAt: "2026-07-27T10:00:00.000Z",
            rawSha256: "a".repeat(64),
          },
          submission: {
            source_id: request.sourceId,
            source_version_id: request.sourceVersionId,
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: "converted.md",
            summary: "A secret document converted to Markdown that still contains a live plaintext password.",
            warnings: [],
            uncertainties: [],
            image_analysis: null,
          },
          conversionReport: { sourceVersionIds: [request.sourceVersionId] },
        }),
      ).rejects.toThrow(ConversionValidationError);

      // Fails closed: no envelope evidence and the staged binary survives.
      await expect(access(request.envelopePath)).rejects.toThrow();
      await expect(access(request.stagedPath)).resolves.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("refuses to finalize a submission whose source_version_id does not match the request", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-conversion-finalize-mismatch-"));
    try {
      const { coordinator, request } = await setUpPreparedRequest(root, "policy.md", "# Original policy\n\nBody.");
      const markdown = await readFixture("converted-policy.md");

      await expect(
        finalizeConversionSubmission({
          root,
          coordinator,
          request,
          markdown,
          provider: {
            kind: "local",
            originalLocator: path.join(root, "policy.md"),
            canonicalLocator: path.join(root, "policy.md"),
            providerItemId: null,
            repository: null,
            refOrCommit: null,
            gitObjectId: null,
            etag: null,
            lastModified: null,
          },
          source: {
            title: "policy.md",
            mimeType: "text/markdown",
            extension: ".md",
            byteSize: Buffer.byteLength("# Original policy\n\nBody.", "utf8"),
            sourceDate: null,
            retrievedAt: "2026-07-27T10:00:00.000Z",
            rawSha256: "a".repeat(64),
          },
          submission: {
            source_id: request.sourceId,
            source_version_id: "source-version:99999999-9999-4999-8999-999999999999",
            copilot_product: "github-copilot",
            session_id: null,
            markdown_path: "converted-policy.md",
            summary: "An escalation policy converted from a Word document into governed Markdown evidence.",
            warnings: [],
            uncertainties: [],
            image_analysis: null,
          },
          conversionReport: { sourceVersionIds: [request.sourceVersionId] },
        }),
      ).rejects.toThrow();

      await expect(access(request.envelopePath)).rejects.toThrow();
      await expect(access(request.stagedPath)).resolves.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
