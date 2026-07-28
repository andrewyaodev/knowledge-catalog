import { z } from "zod";

import { sourceEnvelopeSchema } from "./contracts.js";

/**
 * Reuses the exact `source_id` shape already enforced for durable ingest
 * envelopes (see {@link sourceEnvelopeSchema} in `contracts.ts`) instead of
 * redefining an equivalent regex here. A rubric record's `source_id` must
 * look like a real envelope's `source_id` for the two to ever be
 * cross-checked against durable evidence by the `ingest-evaluate` CLI
 * command.
 */
const sourceIdSchema = sourceEnvelopeSchema.shape.source_id;

/**
 * One human-scored quality rubric record for a single finalized live
 * conversion submission. Every numeric field is a nonnegative integer, and
 * every "recovered/represented/correct" count is bounded by its matching
 * "expected/readable/asserted" denominator -- a reviewer cannot claim to
 * have recovered more diagram labels than were readable in the first
 * place, for example. `reviewed_at` uses the same ISO-8601 datetime shape
 * already required for envelope timestamps elsewhere in the ingest
 * pipeline (`z.iso.datetime()`, which accepts a `Z`-suffixed UTC timestamp
 * with or without milliseconds).
 */
export const evaluationSourceRecordSchema = z
  .strictObject({
    source_id: sourceIdSchema,
    provenance_complete: z.boolean(),
    expected_structures: z.number().int().min(0),
    represented_structures: z.number().int().min(0),
    readable_diagram_labels: z.number().int().min(0),
    recovered_diagram_labels: z.number().int().min(0),
    asserted_relationships: z.number().int().min(0),
    correct_relationships: z.number().int().min(0),
    summary_supported: z.boolean(),
    uncertainty_complete: z.boolean(),
    reviewer: z.email(),
    reviewed_at: z.iso.datetime(),
    notes: z.string(),
  })
  .superRefine((record, ctx) => {
    if (record.represented_structures > record.expected_structures) {
      ctx.addIssue({
        code: "custom",
        path: ["represented_structures"],
        message: "represented_structures must not exceed expected_structures",
      });
    }
    if (record.recovered_diagram_labels > record.readable_diagram_labels) {
      ctx.addIssue({
        code: "custom",
        path: ["recovered_diagram_labels"],
        message: "recovered_diagram_labels must not exceed readable_diagram_labels",
      });
    }
    if (record.correct_relationships > record.asserted_relationships) {
      ctx.addIssue({
        code: "custom",
        path: ["correct_relationships"],
        message: "correct_relationships must not exceed asserted_relationships",
      });
    }
  });

export type EvaluationSourceRecord = z.infer<typeof evaluationSourceRecordSchema>;

/** The strict top-level shape of an `ingest-evaluate` rubric YAML/JSON document: one record per unique source. */
export const evaluationRubricSchema = z
  .array(evaluationSourceRecordSchema)
  .min(1)
  .superRefine((records, ctx) => {
    const firstIndexBySourceId = new Map<string, number>();
    for (const [index, record] of records.entries()) {
      const firstIndex = firstIndexBySourceId.get(record.source_id);
      if (firstIndex !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [index, "source_id"],
          message: `source_id duplicates rubric record ${firstIndex}`,
        });
      } else {
        firstIndexBySourceId.set(record.source_id, index);
      }
    }
  });

export type EvaluationRubric = z.infer<typeof evaluationRubricSchema>;

/**
 * A single gate's outcome. `not_measured` is a distinct third state from
 * `passed`/`failed` -- it means the gate's denominator was zero (nothing
 * to measure), and it must never be treated as passing: an evaluation with
 * no diagrams to score, for example, cannot claim a passing diagram
 * relationship precision just because no relationships were wrong.
 */
export type GateStatus = "passed" | "failed" | "not_measured";

export interface GateResult {
  id: string;
  label: string;
  threshold: number;
  numerator: number;
  denominator: number;
  value: number | null;
  status: GateStatus;
}

export interface SourceFinding {
  source_id: string;
  reviewer: string;
  reviewed_at: string;
  notes: string;
  provenance_complete: boolean;
  expected_structures: number;
  represented_structures: number;
  readable_diagram_labels: number;
  recovered_diagram_labels: number;
  asserted_relationships: number;
  correct_relationships: number;
  summary_supported: boolean;
  uncertainty_complete: boolean;
}

export interface LiveEvaluationScore {
  sample_size: number;
  gates: GateResult[];
  passed: boolean;
  findings: SourceFinding[];
}

interface GateDefinition {
  id: string;
  label: string;
  threshold: number;
  tally: (records: readonly EvaluationSourceRecord[]) => { numerator: number; denominator: number };
}

function countTrue(
  records: readonly EvaluationSourceRecord[],
  predicate: (record: EvaluationSourceRecord) => boolean,
): { numerator: number; denominator: number } {
  return { numerator: records.filter(predicate).length, denominator: records.length };
}

function sumRatio(
  records: readonly EvaluationSourceRecord[],
  numeratorOf: (record: EvaluationSourceRecord) => number,
  denominatorOf: (record: EvaluationSourceRecord) => number,
): { numerator: number; denominator: number } {
  return {
    numerator: records.reduce((total, record) => total + numeratorOf(record), 0),
    denominator: records.reduce((total, record) => total + denominatorOf(record), 0),
  };
}

/**
 * The exact six gates from the Task 11 brief, in the order they are
 * documented there. `diagram_relationship_precision` is the exact id the
 * brief's own RED-test scenario requires; the other five ids are chosen to
 * mirror the brief's wording as closely as possible for report/doc
 * consistency.
 */
const GATE_DEFINITIONS: readonly GateDefinition[] = [
  {
    id: "provenance_completeness",
    label: "Provenance completeness",
    threshold: 1,
    tally: (records) => countTrue(records, (record) => record.provenance_complete),
  },
  {
    id: "structural_coverage",
    label: "Structural page/slide/sheet coverage",
    threshold: 0.98,
    tally: (records) =>
      sumRatio(
        records,
        (record) => record.represented_structures,
        (record) => record.expected_structures,
      ),
  },
  {
    id: "diagram_visible_text_recall",
    label: "Diagram visible-text recall",
    threshold: 0.9,
    tally: (records) =>
      sumRatio(
        records,
        (record) => record.recovered_diagram_labels,
        (record) => record.readable_diagram_labels,
      ),
  },
  {
    id: "diagram_relationship_precision",
    label: "Asserted diagram relationship precision",
    threshold: 0.9,
    tally: (records) =>
      sumRatio(
        records,
        (record) => record.correct_relationships,
        (record) => record.asserted_relationships,
      ),
  },
  {
    id: "summary_claim_support",
    label: "Summaries without unsupported claims",
    threshold: 0.95,
    tally: (records) => countTrue(records, (record) => record.summary_supported),
  },
  {
    id: "uncertainty_accounting",
    label: "Uncertainty accounting for unreadable or ambiguous elements",
    threshold: 1,
    tally: (records) => countTrue(records, (record) => record.uncertainty_complete),
  },
];

/**
 * Scores a rubric of finalized live-conversion quality records against the
 * six fixed gates from the Task 11 brief. This is a pure function with no
 * file I/O and no sample-size constraints, so it stays usable directly in
 * focused unit tests with as few as one record -- the exactly-100-file and
 * at-least-20-diagram production constraints are enforced only by the
 * `ingest-evaluate` CLI command, never here.
 *
 * A gate whose denominator is zero (nothing to measure, for example an
 * empty rubric's structural coverage) is `not_measured`, which always
 * counts as a failure of the overall report -- there is no
 * division-by-zero path that can make a report `passed`.
 */
export function scoreLiveEvaluation(records: readonly EvaluationSourceRecord[]): LiveEvaluationScore {
  const gates: GateResult[] = GATE_DEFINITIONS.map((definition) => {
    const { numerator, denominator } = definition.tally(records);
    if (denominator === 0) {
      return {
        id: definition.id,
        label: definition.label,
        threshold: definition.threshold,
        numerator,
        denominator,
        value: null,
        status: "not_measured",
      };
    }

    const value = numerator / denominator;
    return {
      id: definition.id,
      label: definition.label,
      threshold: definition.threshold,
      numerator,
      denominator,
      value,
      status: value >= definition.threshold ? "passed" : "failed",
    };
  });

  const findings: SourceFinding[] = records.map((record) => ({
    source_id: record.source_id,
    reviewer: record.reviewer,
    reviewed_at: record.reviewed_at,
    notes: record.notes,
    provenance_complete: record.provenance_complete,
    expected_structures: record.expected_structures,
    represented_structures: record.represented_structures,
    readable_diagram_labels: record.readable_diagram_labels,
    recovered_diagram_labels: record.recovered_diagram_labels,
    asserted_relationships: record.asserted_relationships,
    correct_relationships: record.correct_relationships,
    summary_supported: record.summary_supported,
    uncertainty_complete: record.uncertainty_complete,
  }));

  return {
    sample_size: records.length,
    gates,
    passed: gates.every((gate) => gate.status === "passed"),
    findings,
  };
}
