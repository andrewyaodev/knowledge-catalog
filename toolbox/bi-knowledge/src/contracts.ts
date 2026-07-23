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
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Expected a valid calendar date");

const knowledgeId = z
  .string()
  .min(3)
  .regex(/^[a-z0-9][a-z0-9:._-]*$/, "Knowledge IDs must use lowercase stable identifier characters");

export const domainManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Domain ID must be a lowercase slug"),
  title: z.string().min(3),
  owner: z.string().min(3),
  reviewers: z.array(z.string().min(2)).min(2, "At least two authorized reviewers are required"),
  review_interval_days: z.number().int().min(1).max(3650),
  summary: z.string().min(20),
  synonyms: z.array(z.string().min(2)).default([]),
});

const commonPageSchema = z.object({
  type: z.enum(pageTypes),
  title: z.string().min(3),
  description: z.string().min(10),
  knowledge_id: knowledgeId,
  owner: z.string().min(3),
  last_reviewed: isoDate,
  tags: z.array(z.string().min(2)).default([]),
  resource: z.url().optional(),
  related: z.array(knowledgeId).default([]),
  sources: z.array(knowledgeId).default([]),
  aliases: z.array(z.string().min(1)).default([]),
  superseded_by: knowledgeId.optional(),
});

const sourceReferenceSchema = commonPageSchema.extend({
  type: z.literal("source-reference"),
  source_url: z.url(),
  captured_on: isoDate,
  classification: z.string().min(3),
});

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
});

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
