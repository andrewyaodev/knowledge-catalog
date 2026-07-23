import { z } from "zod";

export const sectionNames = [
  "concepts",
  "processes",
  "rules",
  "events",
  "references",
] as const;

export const pageTypes = [
  "business-concept",
  "business-process",
  "runbook",
  "business-rule",
  "decision",
  "gotcha",
  "business-event",
  "source-reference",
] as const;

export type SectionName = (typeof sectionNames)[number];
export type PageType = (typeof pageTypes)[number];

export const allowedTypesBySection: Readonly<Record<SectionName, readonly PageType[]>> = {
  concepts: ["business-concept"],
  processes: ["business-process", "runbook"],
  rules: ["business-rule", "decision", "gotcha"],
  events: ["business-event"],
  references: ["source-reference"],
};

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected an ISO date in YYYY-MM-DD format")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() + 1 === month &&
      date.getUTCDate() === day
    );
  }, "Expected a valid calendar date");

const knowledgeId = z
  .string()
  .min(3)
  .max(200)
  .regex(/^[a-z0-9][a-z0-9:._-]*$/, "Knowledge IDs must use lowercase stable identifier characters");

export const domainManifestSchema = z.strictObject({
  id: z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Domain ID must be a lowercase slug"),
  title: z.string().min(3).max(160),
  owner: z.string().min(3).max(320),
  reviewers: z.array(z.string().min(2).max(320)).min(2, "At least two authorized reviewers are required").max(20),
  review_interval_days: z.number().int().min(1).max(3650),
  summary: z.string().min(20).max(600),
  synonyms: z.array(z.string().min(2).max(80)).max(10).default([]),
});

const commonPageSchema = z.strictObject({
  type: z.enum(pageTypes),
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(1000),
  knowledge_id: knowledgeId,
  owner: z.string().min(3).max(320),
  last_reviewed: isoDate,
  tags: z.array(z.string().min(2).max(80)).max(20).default([]),
  resource: z.url().optional(),
  related: z.array(knowledgeId).max(20).default([]),
  sources: z.array(knowledgeId).max(20).default([]),
  aliases: z.array(z.string().min(1).max(240)).max(20).default([]),
  superseded_by: knowledgeId.optional(),
});

const sourceReferenceSchema = commonPageSchema.extend({
  type: z.literal("source-reference"),
  source_url: z.url(),
  captured_on: isoDate,
  classification: z.string().min(3),
}).strict();

const businessPageSchema = commonPageSchema.extend({
  type: z.enum([
    "business-concept",
    "business-process",
    "runbook",
    "business-rule",
    "decision",
    "gotcha",
    "business-event",
  ]),
  source_url: z.never().optional(),
  captured_on: z.never().optional(),
  classification: z.never().optional(),
}).strict();

export const pageFrontmatterSchema = z.discriminatedUnion("type", [
  sourceReferenceSchema,
  businessPageSchema,
]);

export type DomainManifest = z.infer<typeof domainManifestSchema>;
export type PageFrontmatter = z.infer<typeof pageFrontmatterSchema>;

export interface SourceMetadata {
  sourceKind: "local" | "azure_devops";
  sourcePath: string;
  sourceRefOrCommit: string;
  contentHash: string;
  repository?: string;
}

export interface SourceFile {
  content: string;
  metadata: SourceMetadata;
}

export interface KnowledgeSource {
  getFile(relativePath: string): Promise<SourceFile>;
  listFiles(relativePath: string): Promise<string[]>;
}

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  path?: string;
  knowledgeId?: string;
}

export interface HeadingChunk {
  id: string;
  heading: string;
  level: number;
  text: string;
  ordinal: number;
}

export type FreshnessState = "current" | "due_soon" | "stale";

export interface CatalogPage {
  domainId: string;
  section: SectionName;
  path: string;
  metadata: PageFrontmatter;
  body: string;
  searchableText: string;
  chunks: HeadingChunk[];
  freshness: FreshnessState;
  reviewDueOn: string;
  provenance: SourceMetadata;
}

export interface CatalogDomain {
  manifest: DomainManifest;
  path: string;
  overview: string;
  pages: CatalogPage[];
  freshness: FreshnessState;
}

export interface CatalogBuild {
  schemaVersion: "1.0";
  generatedAt: string;
  sourceRefOrCommit: string;
  domains: CatalogDomain[];
  issues: ValidationIssue[];
}

export interface GapSignal {
  gapId: string;
  recordedAt: string;
  domainId?: string;
  query: string;
  reason: "no_domain_match" | "ambiguous_domain" | "no_knowledge_match" | "missing_relationship";
  searchedSections: SectionName[];
  candidateKnowledgeIds: string[];
}

const sourceMetadataSchema = z.strictObject({
  sourceKind: z.enum(["local", "azure_devops"]),
  sourcePath: z.string(),
  sourceRefOrCommit: z.string(),
  contentHash: z.string(),
  repository: z.string().optional(),
});

const validationIssueSchema = z.strictObject({
  severity: z.enum(["error", "warning"]),
  code: z.string(),
  message: z.string(),
  path: z.string().optional(),
  knowledgeId: z.string().optional(),
});

const headingChunkSchema = z.strictObject({
  id: z.string(),
  heading: z.string(),
  level: z.number().int(),
  text: z.string(),
  ordinal: z.number().int(),
});

const catalogPageSchema = z.strictObject({
  domainId: z.string(),
  section: z.enum(sectionNames),
  path: z.string(),
  metadata: pageFrontmatterSchema,
  body: z.string(),
  searchableText: z.string(),
  chunks: z.array(headingChunkSchema),
  freshness: z.enum(["current", "due_soon", "stale"]),
  reviewDueOn: isoDate,
  provenance: sourceMetadataSchema,
});

const catalogDomainSchema = z.strictObject({
  manifest: domainManifestSchema,
  path: z.string(),
  overview: z.string(),
  pages: z.array(catalogPageSchema),
  freshness: z.enum(["current", "due_soon", "stale"]),
});

export const catalogBuildSchema = z.strictObject({
  schemaVersion: z.literal("1.0"),
  generatedAt: z.iso.datetime(),
  sourceRefOrCommit: z.string(),
  domains: z.array(catalogDomainSchema),
  issues: z.array(validationIssueSchema),
});
