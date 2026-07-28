import { z } from "zod";

export const MAX_BATCH_FILES = 20;
export const MAX_BATCH_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_SOURCE_BYTES = 250 * 1024 * 1024;

export const sourceStatuses = [
  "discovered",
  "fingerprinted",
  "already-ingested",
  "converting",
  "converted",
  "needs-review",
  "failed",
  "promotion-proposed",
  "promoted",
  "deferred",
  "discarded",
] as const;

/**
 * The closed set of human classifications a reviewer may assign after
 * inspecting advisory duplicate/revision evidence (see `analyzeDuplicates`
 * in `duplicates.ts`). This is always a human judgment: nothing in the
 * ingest pipeline assigns or infers this value on a submission's behalf,
 * and `analyzeDuplicates` never reads or writes it.
 */
export const humanDuplicateClassifications = [
  "duplicate",
  "revision",
  "complementary",
  "unrelated",
] as const;

const uuidId = (prefix: string) =>
  z
    .string()
    .regex(
      new RegExp(
        `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`,
      ),
    );
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const nullableText = z.string().min(1).nullable();

export function validateBatchBytes(byteSizes: readonly number[]): void {
  let totalBytes = 0;

  for (const size of byteSizes) {
    if (!Number.isInteger(size) || size < 0) {
      throw new Error("byte sizes must be non-negative integers");
    }

    if (size > MAX_SOURCE_BYTES) {
      throw new Error("source exceeds maximum size");
    }

    if (size > MAX_BATCH_BYTES - totalBytes) {
      throw new Error("batch exceeds maximum size");
    }

    totalBytes += size;
  }
}

export const sourceLocatorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("local"), path: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("https"),
    url: z.url().refine((value) => value.startsWith("https://")),
  }),
  z.strictObject({
    kind: z.enum(["azure_devops_git", "azure_devops_wiki"]),
    organization: z.string().min(1),
    project: z.string().min(1),
    repository: z.string().min(1),
    path: z.string().min(1),
    ref: z.string().min(1),
  }),
]);

export const ingestBatchSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  ingest_id: uuidId("ingest"),
  created_at: z.iso.datetime(),
  sources: z
    .array(z.strictObject({ locator: sourceLocatorSchema }))
    .min(1)
    .max(MAX_BATCH_FILES),
});

export const sourceEnvelopeSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  ingest_id: uuidId("ingest"),
  status: z.enum(sourceStatuses),
  provider: z.strictObject({
    kind: z.enum(["local", "https", "azure_devops_git", "azure_devops_wiki"]),
    original_locator: z.string().min(1),
    canonical_locator: z.string().min(1),
    provider_item_id: nullableText,
    repository: nullableText,
    ref_or_commit: nullableText,
    git_object_id: nullableText,
    etag: nullableText,
    last_modified: nullableText,
  }),
  source: z.strictObject({
    title: z.string().min(1).max(500),
    mime_type: z.string().min(1).max(200),
    extension: z.string().regex(/^\.[a-z0-9]+$/),
    byte_size: z.number().int().min(0).max(MAX_SOURCE_BYTES),
    source_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    retrieved_at: z.iso.datetime(),
    raw_sha256: sha256,
  }),
  conversion: z.strictObject({
    copilot_product: z.enum(["github-copilot", "microsoft-365-copilot"]),
    session_id: nullableText,
    converted_at: z.iso.datetime(),
    markdown_sha256: sha256,
    normalized_text_sha256: sha256,
    near_duplicate_fingerprint: z.string().regex(/^simhash64:v1:[a-f0-9]{16}$/),
    summary: z.string().min(20).max(1000),
    warnings: z.array(z.string().min(1).max(1000)).max(100),
    uncertainties: z.array(z.string().min(1).max(1000)).max(100),
    // Deprecated: always `null`. Retained only for backward-compatible
    // parsing of the field name on already-durable envelopes -- NOT a live,
    // populated timestamp. This envelope is written, reopened, and
    // hash-verified as durable, immutable conversion evidence strictly
    // before the source version's staged binary is ever deleted (see
    // `IngestBatchCoordinator.markConversionDurable` in
    // ../ingest/batch.ts, which appends the durable `converted` registry
    // event and only then removes the staged file). Truthfully recording
    // the deletion moment here would require mutating an
    // already-verified-immutable envelope file after that later deletion,
    // which this codebase deliberately never does. Automatic tracking of
    // staged-binary deletion inside the envelope is therefore deferred/not
    // implemented; the registry's append-only `converted` event (and the
    // staged binary's actual absence from disk) is the authoritative,
    // truthful evidence that cleanup occurred. The schema enforces `null`
    // here (rather than merely documenting it) so no future change can
    // silently start writing a false timestamp.
    staged_binary_deleted_at: z.null(),
  }),
  promotion: z.strictObject({
    candidate_domain_ids: z.array(z.string().min(1)).max(20),
    candidate_knowledge_ids: z.array(z.string().min(1)).max(100),
    promoted_knowledge_ids: z.array(z.string().min(1)).max(100),
  }),
});

export const conversionSubmissionSchema = z.strictObject({
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  copilot_product: z.enum(["github-copilot", "microsoft-365-copilot"]),
  session_id: nullableText,
  markdown_path: z.string().min(1),
  summary: z.string().min(20).max(1000),
  warnings: z.array(z.string().min(1).max(1000)).max(100),
  uncertainties: z.array(z.string().min(1).max(1000)).max(100),
  image_analysis: z
    .strictObject({
      visible_text: z.array(z.string()),
      nodes: z.array(z.string()),
      connections: z.array(
        z.strictObject({ from: z.string(), to: z.string(), label: z.string().nullable() }),
      ),
      groups: z.array(z.strictObject({ name: z.string(), members: z.array(z.string()) })),
    })
    .nullable(),
  // Optional and independent of everything `analyzeDuplicates` computes:
  // a human reviewer may record their own judgment here after inspecting
  // advisory duplicate/revision evidence, but nothing populates or reads
  // this field automatically. Omitted entirely for backward compatibility
  // with submissions written before this field existed; `null` means
  // "explicitly reviewed and left unclassified".
  human_classification: z.enum(humanDuplicateClassifications).nullable().optional(),
});

export const registryEventSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  event_id: uuidId("event"),
  recorded_at: z.iso.datetime(),
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  ingest_id: uuidId("ingest"),
  from_status: z.enum(sourceStatuses).nullable(),
  to_status: z.enum(sourceStatuses),
  detail: z.record(z.string(), z.unknown()),
});

export type SourceLocator = z.infer<typeof sourceLocatorSchema>;
export type IngestBatch = z.infer<typeof ingestBatchSchema>;
export type SourceEnvelope = z.infer<typeof sourceEnvelopeSchema>;
export type ConversionSubmission = z.infer<typeof conversionSubmissionSchema>;
export type RegistryEvent = z.infer<typeof registryEventSchema>;
export type SourceStatus = (typeof sourceStatuses)[number];
export type HumanDuplicateClassification = (typeof humanDuplicateClassifications)[number];
