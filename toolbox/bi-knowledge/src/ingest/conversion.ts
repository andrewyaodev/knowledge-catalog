import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { IssueSeverity, ValidationIssue } from "../contracts.js";
import { scanUnsafeContent } from "../safety.js";
import type { ConversionReport, ConversionRequest } from "./batch.js";
import type { IngestBatchCoordinator } from "./batch.js";
import {
  MAX_SOURCE_BYTES,
  conversionSubmissionSchema,
  sourceEnvelopeSchema,
  type ConversionSubmission,
  type RegistryEvent,
  type SourceEnvelope,
  type SourceLocator,
} from "./contracts.js";
import { hashFile, hashText, normalizeExtractedText, simHash64 } from "./fingerprints.js";

/**
 * Thrown by {@link finalizeConversionSubmission} when
 * {@link validateConversionContent} finds at least one `error`-severity
 * issue. Carrying the exact issues that caused the rejection lets a caller
 * (or a human operator) see precisely what a Copilot conversion must fix
 * without re-running validation. This is always thrown *before* any
 * snapshot, envelope, or report bytes are written -- a rejected submission
 * leaves zero durable evidence behind.
 */
export class ConversionValidationError extends Error {
  public readonly issues: readonly ValidationIssue[];

  public constructor(issues: readonly ValidationIssue[]) {
    super(
      `Conversion submission failed validation: ${issues.map((issue) => issue.code).join(", ") || "unknown error"}`,
    );
    this.name = "ConversionValidationError";
    this.issues = issues;
  }
}

const HEADING_RE = /^#{1,6}\s+\S/m;
const PDF_PAGE_BOUNDARY_RE = /^##\s+Page\s+\d+/m;
const PPTX_SLIDE_BOUNDARY_RE = /^##\s+Slide\s+\d+/m;
const XLSX_SHEET_BOUNDARY_RE = /^##\s+Sheet\s+\S/m;
const IMAGE_VISIBLE_TEXT_RE = /^##\s+Visible text/im;
const IMAGE_NARRATIVE_RE = /^##\s+Narrative/im;
const ACTIVE_CONTENT_RE = /<script[\s>]|<iframe[\s>]|on\w+\s*=/i;
const SOURCE_UNREADABLE_RE = /encrypt|password.protect|unreadable|corrupt|unsupported/i;
const TRUNCATION_NOTICE_RE = /truncat/i;
const TABLE_LINE_RE = /^\s*\|.*\|\s*$/;

/**
 * A Markdown table (a contiguous run of `|`-delimited lines, counting the
 * header and separator rows as overhead) whose data-row count exceeds this
 * threshold must carry an explicit truncation notice somewhere in the
 * document. Chosen as a conservative default for "this table is clearly
 * large enough that a human should be told whether it was truncated"; no
 * single number is specified in the task brief, so this is a judgment call
 * documented in the Task 6 report.
 */
const TABLE_TRUNCATION_ROW_THRESHOLD = 200;

const PNG_MIME_TYPE = "image/png";
const JPEG_MIME_TYPE = "image/jpeg";
const PDF_MIME_TYPE = "application/pdf";
const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Strips a `prefix:` off an id so it is safe to use as a filesystem path segment (mirrors `batch.ts`'s private helper of the same name). */
function idSuffix(prefixedId: string): string {
  const separatorIndex = prefixedId.indexOf(":");
  return separatorIndex === -1 ? prefixedId : prefixedId.slice(separatorIndex + 1);
}

/** Returns `true` when `markdown` contains a Markdown table whose data-row count exceeds {@link TABLE_TRUNCATION_ROW_THRESHOLD} with no truncation notice anywhere in the document. */
function isMissingTruncationNotice(markdown: string): boolean {
  if (TRUNCATION_NOTICE_RE.test(markdown)) {
    return false;
  }

  const lines = markdown.split(/\r\n|\r|\n/);
  let blockLength = 0;
  for (const line of [...lines, ""]) {
    if (TABLE_LINE_RE.test(line)) {
      blockLength += 1;
      continue;
    }
    if (blockLength - 2 > TABLE_TRUNCATION_ROW_THRESHOLD) {
      return true;
    }
    blockLength = 0;
  }
  return false;
}

/** The required Markdown section markers a Copilot conversion of `mimeType` must include, surfaced to Copilot in the request descriptor and enforced by {@link validateConversionContent}. */
function requiredSectionsFor(mimeType: string): readonly string[] {
  switch (mimeType) {
    case PDF_MIME_TYPE:
      return ["## Page <n>"];
    case PPTX_MIME_TYPE:
      return ["## Slide <n>"];
    case XLSX_MIME_TYPE:
      return ["## Sheet <name>"];
    case PNG_MIME_TYPE:
    case JPEG_MIME_TYPE:
      return ["## Visible text", "## Narrative"];
    default:
      return [];
  }
}

/**
 * Validates a Copilot conversion submission's Markdown and structured
 * `submission` metadata against every format-specific coverage rule the
 * Task 6 brief requires, plus the existing secret/sensitive-content
 * scanner. Never short-circuits on the first problem found -- it collects
 * every issue it can so a single validation pass tells a caller everything
 * that must be fixed, not just the first thing. Only an empty Markdown
 * document short-circuits further structural checks, since there is
 * nothing left to meaningfully inspect once that fires.
 */
export function validateConversionContent(
  mimeType: string,
  markdown: string,
  submission: ConversionSubmission,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const report = (severity: IssueSeverity, code: string, message: string): void => {
    issues.push({ severity, code, message, path: submission.markdown_path });
  };

  const parsedSubmission = conversionSubmissionSchema.safeParse(submission);
  if (!parsedSubmission.success) {
    report(
      "error",
      "submission_schema_invalid",
      `Conversion submission does not match the required schema: ${parsedSubmission.error.message}`,
    );
  }

  if (markdown.trim().length === 0) {
    report("error", "markdown_empty", "The converted Markdown document is empty.");
    return issues;
  }

  if (!HEADING_RE.test(markdown)) {
    report(
      "error",
      "markdown_missing_heading",
      "The converted Markdown document does not contain any Markdown heading.",
    );
  }

  if (mimeType === PDF_MIME_TYPE && !PDF_PAGE_BOUNDARY_RE.test(markdown)) {
    report(
      "error",
      "missing_page_boundary",
      "PDF conversions must include an explicit '## Page <n>' boundary marker for every page.",
    );
  }
  if (mimeType === PPTX_MIME_TYPE && !PPTX_SLIDE_BOUNDARY_RE.test(markdown)) {
    report(
      "error",
      "missing_slide_boundary",
      "PPTX conversions must include an explicit '## Slide <n>' boundary marker for every slide.",
    );
  }
  if (mimeType === XLSX_MIME_TYPE && !XLSX_SHEET_BOUNDARY_RE.test(markdown)) {
    report(
      "error",
      "missing_sheet_boundary",
      "XLSX conversions must include an explicit '## Sheet <name>' boundary marker for every sheet.",
    );
  }

  if (isMissingTruncationNotice(markdown)) {
    report(
      "error",
      "table_truncation_missing",
      `A converted Markdown table exceeds ${TABLE_TRUNCATION_ROW_THRESHOLD} data rows with no explicit truncation notice.`,
    );
  }

  if (mimeType === PNG_MIME_TYPE || mimeType === JPEG_MIME_TYPE) {
    const imageAnalysis = submission.image_analysis;
    if (!imageAnalysis) {
      report(
        "error",
        "image_analysis_missing",
        "Image conversions require image_analysis capturing visible text, nodes, connections, and groups.",
      );
    }
    if (!IMAGE_VISIBLE_TEXT_RE.test(markdown)) {
      report(
        "error",
        "image_visible_text_section_missing",
        "Image conversions must include a '## Visible text' section transcribing on-image text.",
      );
    }
    if (!IMAGE_NARRATIVE_RE.test(markdown)) {
      report(
        "error",
        "image_narrative_missing",
        "Image conversions must include a '## Narrative' section describing the image in prose.",
      );
    }
    if (imageAnalysis) {
      const hasRelationships =
        imageAnalysis.connections.length > 0 || imageAnalysis.groups.length > 0;
      if (imageAnalysis.nodes.length > 0 && !hasRelationships && submission.uncertainties.length === 0) {
        report(
          "error",
          "image_uncertainty_missing",
          "Image conversion identifies nodes with no accounted connections or groups, and no explicit uncertainty describing the gap.",
        );
      }
    }
  }

  if (ACTIVE_CONTENT_RE.test(markdown)) {
    report(
      "error",
      "active_content_forbidden",
      "Converted Markdown must not embed a script tag, iframe, or inline event handler.",
    );
  }

  if (submission.warnings.some((warning) => SOURCE_UNREADABLE_RE.test(warning))) {
    report(
      "error",
      "source_unreadable",
      "A conversion warning indicates the source was encrypted, unreadable, corrupt, or unsupported.",
    );
  }

  issues.push(...scanUnsafeContent(markdown, submission.markdown_path));

  return issues;
}

/** Provider metadata `finalizeConversionSubmission` needs to build the envelope's `provider` block. Mirrors `sourceEnvelopeSchema`'s `provider` shape field-for-field. */
export interface FinalizeConversionProviderMetadata {
  kind: SourceLocator["kind"];
  originalLocator: string;
  canonicalLocator: string;
  providerItemId: string | null;
  repository: string | null;
  refOrCommit: string | null;
  gitObjectId: string | null;
  etag: string | null;
  lastModified: string | null;
}

/** Source metadata `finalizeConversionSubmission` needs to build the envelope's `source` block. Mirrors `sourceEnvelopeSchema`'s `source` shape field-for-field. */
export interface FinalizeConversionSourceMetadata {
  title: string;
  mimeType: string;
  extension: string;
  byteSize: number;
  sourceDate: string | null;
  retrievedAt: string;
  rawSha256: string;
}

export interface WriteConversionRequestInput {
  root: string;
  request: ConversionRequest;
  copilotProduct: "github-copilot" | "microsoft-365-copilot";
}

export interface FinalizeConversionInput {
  root: string;
  coordinator: IngestBatchCoordinator;
  request: ConversionRequest;
  markdown: string;
  provider: FinalizeConversionProviderMetadata;
  source: FinalizeConversionSourceMetadata;
  submission: ConversionSubmission;
  conversionReport: ConversionReport;
}

export interface FinalizeConversionResult {
  event: RegistryEvent;
  envelope: SourceEnvelope;
  snapshotPath: string;
  envelopePath: string;
  reportPath: string;
  issues: ValidationIssue[];
}

/**
 * Writes a durable, atomic JSON descriptor telling Copilot exactly what to
 * convert and where to write its output. This is the entire "handoff": it
 * never calls a model or cloud conversion API itself, and it never reads
 * `stagedPath`'s bytes -- only the already-known request metadata a prior
 * `prepare()` call produced.
 */
export async function writeConversionRequest(input: WriteConversionRequestInput): Promise<string> {
  const { root, request, copilotProduct } = input;
  const requestsDir = path.join(root, "ingest", "batches", idSuffix(request.ingestId), "requests");
  await mkdir(requestsDir, { recursive: true });

  const requestFileName = `${idSuffix(request.sourceVersionId)}.json`;
  const requestPath = path.join(requestsDir, requestFileName);
  const tempPath = path.join(requestsDir, `.${requestFileName}-${randomUUID()}.tmp`);

  const snapshotDir = path.dirname(request.envelopePath);
  const document = {
    schema_version: "1.0",
    ingest_id: request.ingestId,
    source_id: request.sourceId,
    source_version_id: request.sourceVersionId,
    staged_path: request.stagedPath,
    mime_type: request.requestedFormat,
    required_sections: requiredSectionsFor(request.requestedFormat),
    limits: {
      max_source_bytes: MAX_SOURCE_BYTES,
      max_markdown_bytes: MAX_SOURCE_BYTES,
    },
    copilot_product: copilotProduct,
    instructions: [
      "Use only the selected Copilot product and the tools already available to it for this conversion; do not invoke any separate OCR, vision, embedding, or document-intelligence service.",
      "Never invent content for text that is unreadable, unclear, ambiguous, or missing from the source -- record it as an explicit uncertainty instead of guessing.",
      "Preserve the full extracted content of the source rather than a summary alone.",
      "For images and slides, separate visible text, structured relationships (nodes, connections, and groups), narrative description, and explicit uncertainty into distinct sections.",
    ],
    output: {
      markdown_path: path.join(snapshotDir, "converted.md"),
      submission_path: path.join(snapshotDir, "submission.json"),
    },
  };

  await writeFile(tempPath, JSON.stringify(document, null, 2), "utf8");
  await rename(tempPath, requestPath);
  return requestPath;
}

/**
 * Validates, durably records, and only then acts on a completed Copilot
 * conversion. This is the sole boundary through which a Copilot conversion
 * can ever become Git-persisted, durable evidence:
 *
 * 1. `validateConversionContent` runs first -- including the existing
 *    secret/sensitive-content scanner -- and if it finds any `error`
 *    severity issue, this throws {@link ConversionValidationError} before
 *    a single byte is written. A rejected submission leaves the staged
 *    binary and the registry's `converting` status exactly as they were.
 * 2. The Markdown snapshot and the `SourceEnvelope` are each written to a
 *    temporary file beside their final destination and then renamed into
 *    place, so a reader never observes a partially written file.
 * 3. Both files are reopened from disk and their hashes re-verified
 *    against what was computed, so durability is proven against what
 *    actually reached the filesystem, not merely what was held in memory.
 * 4. A durable JSONL report row is appended describing this conversion.
 * 5. Only then is `coordinator.markConversionDurable` invoked -- Task 5's
 *    authoritative deletion checkpoint -- which independently re-verifies
 *    the envelope and snapshot before appending the `converted` event and
 *    removing the staged binary.
 */
export async function finalizeConversionSubmission(
  input: FinalizeConversionInput,
): Promise<FinalizeConversionResult> {
  const { request, submission } = input;

  if (
    submission.source_id !== request.sourceId ||
    submission.source_version_id !== request.sourceVersionId
  ) {
    throw new Error(
      `Conversion submission (${submission.source_id}/${submission.source_version_id}) does not match the requested source (${request.sourceId}/${request.sourceVersionId})`,
    );
  }

  const issues = validateConversionContent(request.requestedFormat, input.markdown, submission);
  const errorIssues = issues.filter((issue) => issue.severity === "error");
  if (errorIssues.length > 0) {
    throw new ConversionValidationError(errorIssues);
  }

  const markdownSha256 = hashText(input.markdown);
  const normalizedTextSha256 = hashText(normalizeExtractedText(input.markdown));
  const nearDuplicateFingerprint = simHash64(input.markdown);
  const convertedAt = new Date().toISOString();

  const envelopeCandidate = {
    schema_version: "1.0" as const,
    source_id: request.sourceId,
    source_version_id: request.sourceVersionId,
    ingest_id: request.ingestId,
    status: "converted" as const,
    provider: {
      kind: input.provider.kind,
      original_locator: input.provider.originalLocator,
      canonical_locator: input.provider.canonicalLocator,
      provider_item_id: input.provider.providerItemId,
      repository: input.provider.repository,
      ref_or_commit: input.provider.refOrCommit,
      git_object_id: input.provider.gitObjectId,
      etag: input.provider.etag,
      last_modified: input.provider.lastModified,
    },
    source: {
      title: input.source.title,
      mime_type: input.source.mimeType,
      extension: input.source.extension,
      byte_size: input.source.byteSize,
      source_date: input.source.sourceDate,
      retrieved_at: input.source.retrievedAt,
      raw_sha256: input.source.rawSha256,
    },
    conversion: {
      copilot_product: submission.copilot_product,
      session_id: submission.session_id,
      converted_at: convertedAt,
      markdown_sha256: markdownSha256,
      normalized_text_sha256: normalizedTextSha256,
      near_duplicate_fingerprint: nearDuplicateFingerprint,
      summary: submission.summary,
      warnings: submission.warnings,
      uncertainties: submission.uncertainties,
      staged_binary_deleted_at: null,
    },
    promotion: {
      candidate_domain_ids: [],
      candidate_knowledge_ids: [],
      promoted_knowledge_ids: [],
    },
  };

  const envelope = sourceEnvelopeSchema.parse(envelopeCandidate);

  const snapshotDir = path.dirname(request.envelopePath);
  await mkdir(snapshotDir, { recursive: true });

  const snapshotPath = path.join(snapshotDir, "converted.md");
  const envelopePath = request.envelopePath;

  const snapshotTempPath = path.join(snapshotDir, `.converted-${randomUUID()}.md.tmp`);
  const envelopeTempPath = path.join(snapshotDir, `.envelope-${randomUUID()}.json.tmp`);

  await writeFile(snapshotTempPath, input.markdown, "utf8");
  await rename(snapshotTempPath, snapshotPath);

  await writeFile(envelopeTempPath, JSON.stringify(envelope, null, 2), "utf8");
  await rename(envelopeTempPath, envelopePath);

  // Reopen and re-verify both files against what was actually written to
  // disk before treating any of this as durable evidence.
  const reopenedMarkdown = await readFile(snapshotPath, "utf8");
  if (reopenedMarkdown !== input.markdown) {
    throw new Error(
      `Reopened Markdown snapshot at ${snapshotPath} does not match the content that was written`,
    );
  }
  const reopenedSnapshotHash = await hashFile(snapshotPath);
  if (reopenedSnapshotHash !== markdownSha256) {
    throw new Error(
      `Reopened Markdown snapshot at ${snapshotPath} does not hash to the computed markdown_sha256`,
    );
  }
  const reopenedEnvelope = sourceEnvelopeSchema.parse(
    JSON.parse(await readFile(envelopePath, "utf8")),
  );
  if (reopenedEnvelope.conversion.markdown_sha256 !== markdownSha256) {
    throw new Error(
      `Reopened envelope at ${envelopePath} does not record the computed markdown_sha256`,
    );
  }

  const reportPath = path.join(
    input.root,
    "ingest",
    "batches",
    idSuffix(request.ingestId),
    "report.jsonl",
  );
  await mkdir(path.dirname(reportPath), { recursive: true });
  const reportRow = JSON.stringify({
    recorded_at: convertedAt,
    source_id: request.sourceId,
    source_version_id: request.sourceVersionId,
    ingest_id: request.ingestId,
    envelope_path: envelopePath,
    snapshot_path: snapshotPath,
    markdown_sha256: markdownSha256,
    summary: submission.summary,
    warnings: submission.warnings,
    uncertainties: submission.uncertainties,
  });

  const reportHandle = await open(reportPath, "a");
  try {
    await reportHandle.write(`${reportRow}\n`, null, "utf8");
    await reportHandle.sync();
  } finally {
    await reportHandle.close();
  }

  const event = await input.coordinator.markConversionDurable({
    sourceId: request.sourceId,
    sourceVersionId: request.sourceVersionId,
    ingestId: request.ingestId,
    fromStatus: "converting",
    stagedPath: request.stagedPath,
    snapshotPath,
    envelope: reopenedEnvelope,
    conversionReport: input.conversionReport,
  });

  return {
    event,
    envelope: reopenedEnvelope,
    snapshotPath,
    envelopePath,
    reportPath,
    issues,
  };
}
