import { describe, expect, test } from "bun:test";

import {
  MAX_BATCH_BYTES,
  MAX_SOURCE_BYTES,
  ingestBatchSchema,
  validateBatchBytes,
  sourceEnvelopeSchema,
  conversionSubmissionSchema,
  humanDuplicateClassifications,
  type SourceEnvelope,
} from "../src/ingest/contracts.js";

const source = (index: number) => ({
  locator: { kind: "local" as const, path: `C:\\wiki\\source-${index}.pdf` },
});

describe("ingest contracts", () => {
  test("accepts at most 20 sources", () => {
    expect(
      ingestBatchSchema.parse({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: Array.from({ length: 20 }, (_, index) => source(index)),
      }).sources,
    ).toHaveLength(20);

    expect(() =>
      ingestBatchSchema.parse({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: Array.from({ length: 21 }, (_, index) => source(index)),
      }),
    ).toThrow();
  });

  test("validates batch byte totals at the exact 2 GB boundary", () => {
    const eightMaxSources = Array.from({ length: 8 }, () => MAX_SOURCE_BYTES);
    const exactTotal = MAX_BATCH_BYTES - MAX_SOURCE_BYTES * 8;

    expect(() => validateBatchBytes([...eightMaxSources, exactTotal])).not.toThrow();
    expect(() => validateBatchBytes([...eightMaxSources, exactTotal + 1])).toThrow();
  });

  test("rejects invalid byte sizes and oversize sources", () => {
    expect(() => validateBatchBytes([-1])).toThrow();
    expect(() => validateBatchBytes([1.5])).toThrow();
    expect(() => validateBatchBytes([MAX_SOURCE_BYTES + 1])).toThrow();
  });

  test("requires unavailable metadata to be explicit null", () => {
    const value: SourceEnvelope = sourceEnvelopeSchema.parse({
      schema_version: "1.0",
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      ingest_id: "ingest:33333333-3333-4333-8333-333333333333",
      status: "converted",
      provider: {
        kind: "local",
        original_locator: "C:\\wiki\\policy.pdf",
        canonical_locator: "C:\\wiki\\policy.pdf",
        provider_item_id: null,
        repository: null,
        ref_or_commit: null,
        git_object_id: null,
        etag: null,
        last_modified: null,
      },
      source: {
        title: "Policy",
        mime_type: "application/pdf",
        extension: ".pdf",
        byte_size: 1024,
        source_date: null,
        retrieved_at: "2026-07-27T10:00:00.000Z",
        raw_sha256: "a".repeat(64),
      },
      conversion: {
        copilot_product: "github-copilot",
        session_id: null,
        converted_at: "2026-07-27T10:01:00.000Z",
        markdown_sha256: "b".repeat(64),
        normalized_text_sha256: "c".repeat(64),
        near_duplicate_fingerprint: "simhash64:v1:0123456789abcdef",
        summary: "This policy defines the support case lifecycle.",
        warnings: [],
        uncertainties: [],
        staged_binary_deleted_at: null,
      },
      promotion: {
        candidate_domain_ids: ["customer-support"],
        candidate_knowledge_ids: [],
        promoted_knowledge_ids: [],
      },
    });

    expect(value.provider.etag).toBeNull();
    expect(value.status).toBe("converted");
  });

  test("rejects a non-null staged_binary_deleted_at -- the field is deprecated and always null (rf2)", () => {
    // The staged binary this source version refers to is only ever deleted
    // *after* this exact envelope has already been written, reopened, and
    // hash-verified as durable evidence (see
    // `IngestBatchCoordinator.markConversionDurable`'s docstring in
    // src/ingest/batch.ts). Truthfully recording the deletion moment here
    // would require mutating an already-verified-immutable envelope file
    // after the fact, which this codebase deliberately never does. The
    // schema therefore enforces this field can only ever be `null` --
    // preventing any future code from writing a false timestamp here by
    // construction, rather than merely documenting the constraint.
    const buildCandidate = (stagedBinaryDeletedAt: unknown) => ({
      schema_version: "1.0",
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      ingest_id: "ingest:33333333-3333-4333-8333-333333333333",
      status: "converted",
      provider: {
        kind: "local",
        original_locator: "C:\\wiki\\policy.pdf",
        canonical_locator: "C:\\wiki\\policy.pdf",
        provider_item_id: null,
        repository: null,
        ref_or_commit: null,
        git_object_id: null,
        etag: null,
        last_modified: null,
      },
      source: {
        title: "Policy",
        mime_type: "application/pdf",
        extension: ".pdf",
        byte_size: 1024,
        source_date: null,
        retrieved_at: "2026-07-27T10:00:00.000Z",
        raw_sha256: "a".repeat(64),
      },
      conversion: {
        copilot_product: "github-copilot",
        session_id: null,
        converted_at: "2026-07-27T10:01:00.000Z",
        markdown_sha256: "b".repeat(64),
        normalized_text_sha256: "c".repeat(64),
        near_duplicate_fingerprint: "simhash64:v1:0123456789abcdef",
        summary: "This policy defines the support case lifecycle.",
        warnings: [],
        uncertainties: [],
        staged_binary_deleted_at: stagedBinaryDeletedAt,
      },
      promotion: {
        candidate_domain_ids: ["customer-support"],
        candidate_knowledge_ids: [],
        promoted_knowledge_ids: [],
      },
    });

    // Backward compatible: null (the only value any code ever writes) still parses.
    expect(() => sourceEnvelopeSchema.parse(buildCandidate(null))).not.toThrow();

    // A real-looking timestamp must be rejected -- the schema itself must
    // never allow a false "this was deleted at this moment" claim.
    expect(() => sourceEnvelopeSchema.parse(buildCandidate("2026-07-27T10:05:00.000Z"))).toThrow();
  });

  const validSubmissionBase = {
    source_id: "source:11111111-1111-4111-8111-111111111111",
    source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
    copilot_product: "github-copilot" as const,
    session_id: null,
    markdown_path: "converted.md",
    summary: "A policy document converted from a Word document describing escalation rules.",
    warnings: [],
    uncertainties: [],
    image_analysis: null,
  };

  test("accepts every enumerated human_classification value on a conversion submission", () => {
    for (const classification of humanDuplicateClassifications) {
      const parsed = conversionSubmissionSchema.parse({
        ...validSubmissionBase,
        human_classification: classification,
      });

      expect(parsed.human_classification).toBe(classification);
    }
  });

  test("treats an omitted or explicit-null human_classification as unset, for backward compatibility", () => {
    const omitted = conversionSubmissionSchema.parse(validSubmissionBase);
    expect(Object.prototype.hasOwnProperty.call(omitted, "human_classification")).toBe(false);
    expect(omitted.human_classification).toBeUndefined();

    const explicitNull = conversionSubmissionSchema.parse({
      ...validSubmissionBase,
      human_classification: null,
    });
    expect(explicitNull.human_classification).toBeNull();
  });

  test("rejects a human_classification value outside the closed enum", () => {
    expect(() =>
      conversionSubmissionSchema.parse({
        ...validSubmissionBase,
        human_classification: "bogus",
      }),
    ).toThrow();
  });
});
