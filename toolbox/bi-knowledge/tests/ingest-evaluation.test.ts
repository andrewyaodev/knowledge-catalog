import { describe, expect, test } from "bun:test";

import {
  evaluationRubricSchema,
  evaluationSourceRecordSchema,
  scoreLiveEvaluation,
  type EvaluationSourceRecord,
} from "../src/ingest/evaluation.js";

/**
 * A single rubric record that otherwise satisfies every gate at or above
 * its threshold (100% provenance, 100% structural coverage, ~92% diagram
 * recall, 100% summary support, 100% uncertainty accounting), except for
 * asserted diagram relationship precision, which is deliberately 8/10 --
 * below the >=90% gate. This isolates the one gate under test.
 */
function baseRecord(overrides: Partial<EvaluationSourceRecord> = {}): EvaluationSourceRecord {
  return {
    source_id: "source:11111111-1111-4111-8111-111111111111",
    provenance_complete: true,
    expected_structures: 20,
    represented_structures: 20,
    readable_diagram_labels: 12,
    recovered_diagram_labels: 11,
    asserted_relationships: 10,
    correct_relationships: 8,
    summary_supported: true,
    uncertainty_complete: true,
    reviewer: "reviewer@example.com",
    reviewed_at: "2026-07-27T10:00:00Z",
    notes: "",
    ...overrides,
  };
}

describe("scoreLiveEvaluation", () => {
  test("8/10 asserted diagram relationships yields precision 0.8, fails the report, and lists diagram_relationship_precision", () => {
    const report = scoreLiveEvaluation([baseRecord()]);

    const relationshipGate = report.gates.find((gate) => gate.id === "diagram_relationship_precision");
    expect(relationshipGate).toBeDefined();
    expect(relationshipGate?.value).toBe(0.8);
    expect(relationshipGate?.status).toBe("failed");

    expect(report.passed).toBe(false);
    expect(report.gates.filter((gate) => gate.status !== "passed").map((gate) => gate.id)).toContain(
      "diagram_relationship_precision",
    );
  });

  test("a rubric meeting every threshold passes overall", () => {
    const report = scoreLiveEvaluation([baseRecord({ correct_relationships: 10 })]);

    expect(report.passed).toBe(true);
    for (const gate of report.gates) {
      expect(gate.status).toBe("passed");
    }
  });

  test("structural coverage below 98% fails only that gate", () => {
    const report = scoreLiveEvaluation([
      baseRecord({ correct_relationships: 10, expected_structures: 20, represented_structures: 19 }),
    ]);

    const gate = report.gates.find((entry) => entry.id === "structural_coverage");
    expect(gate?.value).toBe(0.95);
    expect(gate?.status).toBe("failed");
    expect(report.passed).toBe(false);
  });

  test("an empty rubric yields not_measured for every gate and never passes", () => {
    const report = scoreLiveEvaluation([]);

    expect(report.sample_size).toBe(0);
    for (const gate of report.gates) {
      expect(gate.status).toBe("not_measured");
      expect(gate.value).toBeNull();
    }
    expect(report.passed).toBe(false);
  });

  test("preserves per-source findings for every rubric record", () => {
    const record = baseRecord({ correct_relationships: 10 });
    const report = scoreLiveEvaluation([record]);

    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({
      source_id: record.source_id,
      reviewer: record.reviewer,
      reviewed_at: record.reviewed_at,
    });
  });
});

describe("evaluationRubricSchema", () => {
  test("accepts a well-formed single-record rubric", () => {
    const result = evaluationRubricSchema.safeParse([baseRecord({ correct_relationships: 10 })]);
    expect(result.success).toBe(true);
  });

  test("rejects an empty rubric array", () => {
    const result = evaluationRubricSchema.safeParse([]);
    expect(result.success).toBe(false);
  });

  test("rejects duplicate source IDs so production samples cannot be inflated", () => {
    const duplicateSourceId = "source:11111111-1111-4111-8111-111111111111";
    const result = evaluationRubricSchema.safeParse([
      baseRecord({ source_id: duplicateSourceId }),
      baseRecord({ source_id: duplicateSourceId, reviewed_at: "2026-07-27T11:00:00Z" }),
    ]);

    expect(result.success).toBe(false);
  });

  test("rejects a negative count", () => {
    const result = evaluationSourceRecordSchema.safeParse(baseRecord({ expected_structures: -1 }));
    expect(result.success).toBe(false);
  });

  test("rejects recovered_diagram_labels exceeding readable_diagram_labels", () => {
    const result = evaluationSourceRecordSchema.safeParse(
      baseRecord({ readable_diagram_labels: 5, recovered_diagram_labels: 6 }),
    );
    expect(result.success).toBe(false);
  });

  test("rejects correct_relationships exceeding asserted_relationships", () => {
    const result = evaluationSourceRecordSchema.safeParse(
      baseRecord({ asserted_relationships: 5, correct_relationships: 6 }),
    );
    expect(result.success).toBe(false);
  });

  test("rejects represented_structures exceeding expected_structures", () => {
    const result = evaluationSourceRecordSchema.safeParse(
      baseRecord({ expected_structures: 5, represented_structures: 6 }),
    );
    expect(result.success).toBe(false);
  });

  test("rejects a malformed reviewer email", () => {
    const result = evaluationSourceRecordSchema.safeParse(baseRecord({ reviewer: "not-an-email" }));
    expect(result.success).toBe(false);
  });

  test("rejects a malformed reviewed_at timestamp", () => {
    const result = evaluationSourceRecordSchema.safeParse(baseRecord({ reviewed_at: "07/27/2026" }));
    expect(result.success).toBe(false);
  });

  test("rejects a malformed source_id", () => {
    const result = evaluationSourceRecordSchema.safeParse(baseRecord({ source_id: "not-a-source-id" }));
    expect(result.success).toBe(false);
  });

  test("rejects unrecognized extra fields", () => {
    const result = evaluationSourceRecordSchema.safeParse({
      ...baseRecord(),
      unexpected_field: "nope",
    });
    expect(result.success).toBe(false);
  });
});
