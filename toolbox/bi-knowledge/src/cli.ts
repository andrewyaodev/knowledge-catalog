#!/usr/bin/env node

import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { cac } from "cac";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import {
  AzureDevOpsKnowledgeSource,
  type AzureDevOpsSourceConfig,
} from "./ado-source.js";
import {
  AzureDevOpsWorkItemClient,
  type FreshnessReport,
} from "./ado-work-items.js";
import { buildCatalog } from "./catalog.js";
import { catalogBuildSchema, type KnowledgeSource } from "./contracts.js";
import { IngestBatchCoordinator, type ConversionRequest } from "./ingest/batch.js";
import {
  assertReopenedEnvelopeMatchesMarkdown,
  finalizeConversionSubmission,
  writeConversionRequest,
  type FinalizeConversionProviderMetadata,
  type FinalizeConversionSourceMetadata,
} from "./ingest/conversion.js";
import {
  conversionSubmissionSchema,
  humanDuplicateClassifications,
  sourceEnvelopeSchema,
  type RegistryEvent,
  type SourceEnvelope,
  type SourceStatus,
} from "./ingest/contracts.js";
import { analyzeDuplicates, type DuplicateFingerprint } from "./ingest/duplicates.js";
import {
  buildPromotionProposal,
  validatePromotionProposal,
  type BusinessPageFrontmatter,
  type SourceReferenceFrontmatter,
} from "./ingest/promotion.js";
import { JsonlIngestRegistry } from "./ingest/registry.js";
import { loadBundle } from "./loader.js";
import { startMcpServer } from "./mcp.js";
import { writeProjections } from "./projections.js";
import { CachingKnowledgeSource, LocalKnowledgeSource } from "./source.js";
import { validateBundle } from "./validator.js";

export interface CliIo {
  stdout(line: string): void;
  stderr(line: string): void;
}

const defaultCliIo: CliIo = {
  stdout: (line: string) => console.log(line),
  stderr: (line: string) => console.error(line),
};

interface SourceOptions {
  source?: string;
  domainsRoot?: string;
  adoOrganization?: string;
  adoProject?: string;
  adoRepository?: string;
  adoRef?: string;
  adoAllow?: string[];
}

function addSourceOptions(command: ReturnType<ReturnType<typeof cac>["command"]>): void {
  command
    .option("--source <path>", "Local source root")
    .option("--domains-root <path>", "Domain root within the source", { default: "domains" })
    .option("--ado-organization <name>", "Azure DevOps organization")
    .option("--ado-project <name>", "Azure DevOps project")
    .option("--ado-repository <name>", "Azure DevOps repository")
    .option("--ado-ref <ref>", "Azure DevOps branch ref", { default: "refs/heads/main" })
    .option("--ado-allow <path...>", "Allowlisted Azure DevOps source paths", {
      default: ["domains/**"],
    });
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function pathExists(candidatePath: string): Promise<boolean> {
  try {
    await access(candidatePath);
    return true;
  } catch {
    return false;
  }
}

async function findFilesMatching(
  root: string,
  predicate: (fileName: string) => boolean,
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }

  const matches: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      matches.push(...(await findFilesMatching(entryPath, predicate)));
    } else if (predicate(entry.name)) {
      matches.push(entryPath);
    }
  }
  return matches;
}

async function findFilesNamed(root: string, fileName: string): Promise<string[]> {
  return findFilesMatching(root, (name) => name === fileName);
}

async function parseStructuredFile(filePath: string): Promise<unknown> {
  const raw = await readFile(filePath, "utf8");
  return filePath.toLowerCase().endsWith(".json") ? JSON.parse(raw) : (parseYaml(raw) as unknown);
}

async function assertValidCatalogIfProvided(catalogPath: string | undefined): Promise<void> {
  if (!catalogPath) {
    return;
  }
  catalogBuildSchema.parse(JSON.parse(await readFile(catalogPath, "utf8")));
}

function latestStatusFor(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): SourceStatus | null {
  const events = registry
    .eventsForSource(sourceId)
    .filter((event) => event.source_version_id === sourceVersionId);
  const latest = events[events.length - 1];
  return latest ? latest.to_status : null;
}

function findRegistryEvent(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
  toStatus: SourceStatus,
): RegistryEvent | undefined {
  return registry
    .eventsForSource(sourceId)
    .find((event) => event.source_version_id === sourceVersionId && event.to_status === toStatus);
}

function findSourceIdForVersion(registry: JsonlIngestRegistry, sourceVersionId: string): string | null {
  const match = registry.allEvents().find((event) => event.source_version_id === sourceVersionId);
  return match ? match.source_id : null;
}

function findCanonicalStagedPathForVersion(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): string | null {
  const events = registry
    .eventsForSource(sourceId)
    .filter((event) => event.source_version_id === sourceVersionId);
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const stagedPath = events[index]!.detail.staged_path;
    if (typeof stagedPath === "string" && stagedPath.length > 0) {
      return stagedPath;
    }
  }
  return null;
}

function buildFinalizeMetadata(
  registry: JsonlIngestRegistry,
  sourceId: string,
  sourceVersionId: string,
): { provider: FinalizeConversionProviderMetadata; source: FinalizeConversionSourceMetadata } {
  const fingerprinted = findRegistryEvent(registry, sourceId, sourceVersionId, "fingerprinted");
  if (!fingerprinted) {
    throw new Error(`Registry has no fingerprinted evidence for source version "${sourceVersionId}"`);
  }

  const canonicalLocator = String(fingerprinted.detail.canonical_locator ?? "");
  const provider: FinalizeConversionProviderMetadata = {
    kind: "local",
    originalLocator: canonicalLocator,
    canonicalLocator,
    providerItemId: null,
    repository: null,
    refOrCommit: null,
    gitObjectId: null,
    etag: null,
    lastModified: null,
  };

  const source: FinalizeConversionSourceMetadata = {
    title: path.basename(canonicalLocator),
    mimeType: String(fingerprinted.detail.mime_type ?? ""),
    extension: String(fingerprinted.detail.extension ?? ""),
    byteSize: Number(fingerprinted.detail.byte_size ?? 0),
    sourceDate: null,
    retrievedAt: new Date().toISOString(),
    rawSha256: String(fingerprinted.detail.raw_sha256 ?? ""),
  };

  return { provider, source };
}

interface DurableManifestRequestEntry {
  source_id: string;
  source_version_id: string;
  staged_path: string;
  envelope_path: string;
  requested_format: string;
}

interface DurableManifestDocument {
  ingest_id: string;
  requests: DurableManifestRequestEntry[];
}

async function findDurableConversionRequest(
  workspace: string,
  sourceId: string,
  sourceVersionId: string,
): Promise<ConversionRequest | null> {
  const manifestPaths = await findFilesNamed(path.join(workspace, "ingest", "batches"), "manifest.yaml");
  for (const manifestPath of manifestPaths) {
    const manifest = parseYaml(await readFile(manifestPath, "utf8")) as DurableManifestDocument;
    const match = manifest.requests.find(
      (entry) => entry.source_id === sourceId && entry.source_version_id === sourceVersionId,
    );
    if (match) {
      return {
        ingestId: manifest.ingest_id,
        sourceId: match.source_id,
        sourceVersionId: match.source_version_id,
        stagedPath: match.staged_path,
        envelopePath: match.envelope_path,
        requestedFormat: match.requested_format,
      };
    }
  }
  return null;
}

const DEFAULT_MAX_SIMHASH_DISTANCE = 8;

const duplicateDecisionInputSchema = z.strictObject({
  source_id: z.string().min(1),
  kind: z.enum(["already-ingested", "new-version", "format-variant", "possible-duplicate"]),
  evidence: z.array(z.string()),
  sim_hash_distance: z.number().nullable(),
  human_classification: z.enum(humanDuplicateClassifications).nullable(),
});

const promotableSectionSchema = z.enum(["concepts", "processes", "rules", "events"]);
const providerStatusSchema = z.enum([
  "verified",
  "provider_changed",
  "provider_unavailable",
  "provider_unverifiable",
]);

const ingestProposalFileSchema = z.strictObject({
  ingest_id: z.string().min(1),
  domain_id: z.string().min(1),
  section: promotableSectionSchema,
  page: z.record(z.string(), z.unknown()),
  body: z.string().min(1),
  evidence: z.strictObject({
    provider_status: providerStatusSchema,
    warnings: z.array(z.string()),
    uncertainties: z.array(z.string()),
    duplicate_decisions: z.array(duplicateDecisionInputSchema),
  }),
  source_references: z.array(z.record(z.string(), z.unknown())),
  accepted_snapshots: z.array(
    z.strictObject({ source_id: z.string().min(1), source_version_id: z.string().min(1) }),
  ),
});

const persistedDuplicateDecisionSchema = z.strictObject({
  source_id: z.string(),
  kind: z.enum(["already-ingested", "new-version", "format-variant", "possible-duplicate"]),
  evidence: z.array(z.string()),
  sim_hash_distance: z.number().nullable(),
  human_classification: z.string().nullable(),
});

const promotionReviewDocumentSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  ingest_id: z.string(),
  domain_id: z.string(),
  section: promotableSectionSchema,
  knowledge_id: z.string(),
  source_reference_knowledge_ids: z.array(z.string()),
  source_version_ids: z.array(z.string()),
  duplicate_decisions: z.array(persistedDuplicateDecisionSchema),
  provider_status: providerStatusSchema,
  warnings: z.array(z.string()),
  uncertainties: z.array(z.string()),
  owner: z.string(),
  reviewer_group: z.array(z.string()),
  proposed_at: z.string(),
});

export async function runCli(
  argv: string[] = process.argv,
  io: CliIo = defaultCliIo,
): Promise<number> {
  let exitCode = 0;
  const cli = cac("bi-knowledge").version("0.1.0").help();

  const validate = cli.command("validate", "Validate a governed knowledge bundle");
  addSourceOptions(validate);
  validate.option("--at <iso-date>", "Validation time for freshness");
  validate.action(async (options: SourceOptions & { at?: string }) => {
    const result = await createBuild(options);
    const hasErrors = result.issues.some((issue) => issue.severity === "error");
    io.stdout(JSON.stringify({ valid: !hasErrors, issues: result.issues }, null, 2));
    if (hasErrors) {
      exitCode = 1;
    }
  });

  const build = cli.command("build", "Validate and generate Wiki/catalog projections");
  addSourceOptions(build);
  build
    .option("--output <path>", "Generated output directory", { default: ".generated" })
    .option("--at <iso-date>", "Build time for freshness");
  build.action(async (options: SourceOptions & { output: string; at?: string }) => {
    const result = await createBuild(options);
    const output = await writeProjections(result.catalog, result.issues, options.output);
    io.stdout(JSON.stringify(output, null, 2));
  });

  cli
    .command("mcp", "Run the domain-aware MCP server over a generated catalog")
    .option("--catalog <path>", "Path to catalog.json", { default: ".generated/catalog.json" })
    .option("--gap-store <path>", "Append-only Gap Signal file", { default: ".generated/gaps.jsonl" })
    .action(async (options: { catalog: string; gapStore: string }) => {
      await startMcpServer(options.catalog, options.gapStore);
    });

  cli
    .command("freshness-queue", "Create or update one ADO review work item per stale domain")
    .option("--report <path>", "Path to freshness-report.json", {
      default: ".generated/freshness-report.json",
    })
    .option("--organization-url <url>", "Azure DevOps organization URL")
    .option("--project <name>", "Azure DevOps project")
    .option("--work-item-type <type>", "Work item type", { default: "Task" })
    .option("--area-path <path>", "Optional ADO area path")
    .option("--terminal-state <state...>", "Completed work item states to exclude", {
      default: ["Closed", "Done", "Removed"],
    })
    .action(
      async (options: {
        report: string;
        organizationUrl?: string;
        project?: string;
        workItemType: string;
        areaPath?: string;
        terminalState?: string[];
      }) => {
        const organizationUrl = options.organizationUrl ?? process.env.SYSTEM_COLLECTIONURI;
        const project = options.project ?? process.env.SYSTEM_TEAMPROJECT;
        if (!organizationUrl || !project) {
          throw new Error("freshness-queue requires organization URL and project");
        }
        const report = JSON.parse(await readFile(options.report, "utf8")) as FreshnessReport;
        const pipelineToken = process.env.SYSTEM_ACCESSTOKEN?.trim();
        const client = new AzureDevOpsWorkItemClient({
          organizationUrl,
          project,
          workItemType: options.workItemType,
          areaPath: options.areaPath,
          terminalStates: options.terminalState,
        }, fetch, pipelineToken ? async () => pipelineToken : undefined);
        io.stdout(JSON.stringify(await client.syncFreshnessQueue(report), null, 2));
      },
    );

  cli
    .command("ingest-prepare", "Stage a manifest of sources and write conversion requests")
    .option("--manifest <path>", "Ingest batch manifest YAML/JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .action(async (options: { manifest?: string; workspace?: string }) => {
      if (!options.manifest || !options.workspace) {
        throw new Error("ingest-prepare requires --manifest and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const rawManifest = await parseStructuredFile(options.manifest);
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);
      const prepared = await coordinator.prepare(rawManifest);

      const requestPaths: string[] = [];
      for (const request of prepared.requests) {
        requestPaths.push(
          await writeConversionRequest({ root: workspace, request, copilotProduct: "github-copilot" }),
        );
      }

      io.stdout(
        JSON.stringify(
          {
            requests: prepared.requests.map((request, index) => ({
              source_id: request.sourceId,
              source_version_id: request.sourceVersionId,
              staged_path: request.stagedPath,
              envelope_path: request.envelopePath,
              requested_format: request.requestedFormat,
              request_path: requestPaths[index],
            })),
            reused: prepared.reused.map((entry) => ({
              source_id: entry.sourceId,
              source_version_id: entry.sourceVersionId,
            })),
            failures: prepared.failures.map((failure) => ({
              locator: failure.locator,
              message: failure.message,
              retained_input_path: failure.retainedInputPath,
            })),
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-finalize", "Finalize a Copilot conversion submission into durable evidence")
    .option("--submission <path>", "Conversion submission JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .action(async (options: { submission?: string; workspace?: string }) => {
      if (!options.submission || !options.workspace) {
        throw new Error("ingest-finalize requires --submission and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const submission = conversionSubmissionSchema.parse(
        JSON.parse(await readFile(options.submission, "utf8")),
      );

      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);

      const request = await findDurableConversionRequest(
        workspace,
        submission.source_id,
        submission.source_version_id,
      );
      if (!request) {
        throw new Error(
          `No durable conversion request found for source version "${submission.source_version_id}"`,
        );
      }

      const fromStatus = latestStatusFor(registry, submission.source_id, submission.source_version_id);
      if (!fromStatus) {
        throw new Error(
          `No recorded registry status for source version "${submission.source_version_id}"`,
        );
      }

      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus,
      });

      const { provider, source } = buildFinalizeMetadata(
        registry,
        submission.source_id,
        submission.source_version_id,
      );

      const markdown = await readFile(submission.markdown_path, "utf8");

      const result = await finalizeConversionSubmission({
        root: workspace,
        coordinator,
        request,
        markdown,
        provider,
        source,
        submission,
        conversionReport: { sourceVersionIds: [submission.source_version_id] },
      });

      io.stdout(
        JSON.stringify(
          {
            envelope_path: result.envelopePath,
            snapshot_path: result.snapshotPath,
            report_path: result.reportPath,
            issues: result.issues,
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-analyze", "Analyze accepted envelopes for duplicate/revision candidates")
    .option("--ingest-id <id>", "Ingest batch id to analyze")
    .option("--workspace <path>", "Ingest workspace root")
    .option("--catalog <path>", "Optional catalog.json to validate against")
    .action(async (options: { ingestId?: string; workspace?: string; catalog?: string }) => {
      if (!options.ingestId || !options.workspace) {
        throw new Error("ingest-analyze requires --ingest-id and --workspace");
      }
      await assertValidCatalogIfProvided(options.catalog);

      const workspace = path.resolve(options.workspace);
      const envelopePaths = await findFilesNamed(
        path.join(workspace, "ingest", "snapshots"),
        "envelope.json",
      );

      const known: Array<{ envelope: SourceEnvelope; fingerprint: DuplicateFingerprint }> = [];
      for (const envelopePath of envelopePaths) {
        const envelope = sourceEnvelopeSchema.parse(JSON.parse(await readFile(envelopePath, "utf8")));
        known.push({
          envelope,
          fingerprint: {
            sourceId: envelope.source_id,
            canonicalLocator: envelope.provider.canonical_locator,
            rawSha256: envelope.source.raw_sha256,
            normalizedTextSha256: envelope.conversion.normalized_text_sha256,
            simHash: envelope.conversion.near_duplicate_fingerprint,
          },
        });
      }

      const candidates = known
        .filter((entry) => entry.envelope.ingest_id === options.ingestId)
        .map((entry) => ({
          source_id: entry.envelope.source_id,
          source_version_id: entry.envelope.source_version_id,
          duplicates: analyzeDuplicates(
            entry.fingerprint,
            known
              .filter((other) => other.envelope.source_version_id !== entry.envelope.source_version_id)
              .map((other) => other.fingerprint),
            DEFAULT_MAX_SIMHASH_DISTANCE,
          ).map((candidate) => ({
            source_id: candidate.sourceId,
            kind: candidate.kind,
            evidence: candidate.evidence,
            sim_hash_distance: candidate.simHashDistance,
            human_classification: candidate.humanClassification,
          })),
        }));

      io.stdout(JSON.stringify({ ingest_id: options.ingestId, candidates }, null, 2));
    });

  cli
    .command("ingest-propose", "Build a governed promotion proposal from accepted evidence")
    .option("--proposal <path>", "Proposal definition YAML/JSON file")
    .option("--workspace <path>", "Ingest workspace root")
    .option("--catalog <path>", "Optional catalog.json to validate against")
    .action(async (options: { proposal?: string; workspace?: string; catalog?: string }) => {
      if (!options.proposal || !options.workspace) {
        throw new Error("ingest-propose requires --proposal and --workspace");
      }
      await assertValidCatalogIfProvided(options.catalog);

      const workspace = path.resolve(options.workspace);
      const proposal = ingestProposalFileSchema.parse(await parseStructuredFile(options.proposal));
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));

      const result = await buildPromotionProposal({
        repositoryRoot: workspace,
        ingestId: proposal.ingest_id,
        domainId: proposal.domain_id,
        section: proposal.section,
        page: proposal.page as unknown as BusinessPageFrontmatter,
        body: proposal.body,
        evidence: {
          providerStatus: proposal.evidence.provider_status,
          warnings: proposal.evidence.warnings,
          uncertainties: proposal.evidence.uncertainties,
          duplicateDecisions: proposal.evidence.duplicate_decisions.map((decision) => ({
            sourceId: decision.source_id,
            kind: decision.kind,
            evidence: decision.evidence,
            simHashDistance: decision.sim_hash_distance,
            humanClassification: decision.human_classification,
          })),
        },
        sourceReferences: proposal.source_references as unknown as SourceReferenceFrontmatter[],
        acceptedSnapshots: proposal.accepted_snapshots.map((snapshot) => ({
          sourceId: snapshot.source_id,
          sourceVersionId: snapshot.source_version_id,
        })),
        registry,
      });

      io.stdout(
        JSON.stringify(
          {
            proposed_path: result.proposedPath,
            reference_paths: result.referencePaths,
            review_path: result.reviewPath,
          },
          null,
          2,
        ),
      );
    });

  cli
    .command("ingest-validate", "Recursively validate durable ingest evidence and promotion proposals")
    .option("--source <path>", "Repository root to validate")
    .action(async (options: { source?: string }) => {
      if (!options.source) {
        throw new Error("ingest-validate requires --source");
      }

      const source = path.resolve(options.source);
      const ingestRoot = path.join(source, "ingest");

      if (!(await pathExists(ingestRoot))) {
        io.stdout(JSON.stringify({ valid: true, issues: [] }, null, 2));
        return;
      }

      const issues: string[] = [];

      const envelopePaths = await findFilesNamed(path.join(ingestRoot, "snapshots"), "envelope.json");
      for (const envelopePath of envelopePaths) {
        try {
          const envelope = sourceEnvelopeSchema.parse(JSON.parse(await readFile(envelopePath, "utf8")));
          const markdownPath = path.join(path.dirname(envelopePath), "converted.md");
          if (!(await pathExists(markdownPath))) {
            issues.push(`Missing markdown snapshot alongside envelope at "${envelopePath}"`);
            continue;
          }
          const markdown = await readFile(markdownPath, "utf8");
          assertReopenedEnvelopeMatchesMarkdown(envelope, markdown, envelopePath);
        } catch (error) {
          issues.push(`Envelope at "${envelopePath}" is invalid: ${formatError(error)}`);
        }
      }

      const reviewPaths = await findFilesMatching(ingestRoot, (name) => name.endsWith(".review.json"));
      for (const reviewPath of reviewPaths) {
        try {
          const review = promotionReviewDocumentSchema.parse(JSON.parse(await readFile(reviewPath, "utf8")));
          const result = validatePromotionProposal(review);
          for (const issue of result.issues) {
            issues.push(`Review at "${reviewPath}": ${issue}`);
          }
        } catch (error) {
          issues.push(`Review at "${reviewPath}" is invalid: ${formatError(error)}`);
        }
      }

      io.stdout(JSON.stringify({ valid: issues.length === 0, issues }, null, 2));
      if (issues.length > 0) {
        exitCode = 1;
      }
    });

  cli
    .command("ingest-cleanup", "Discard a staged source version that will not be converted")
    .option("--ingest-id <id>", "Ingest batch id")
    .option("--source-version <id>", "Exact source version id to clean up")
    .option("--workspace <path>", "Ingest workspace root")
    .action(async (options: { ingestId?: string; sourceVersion?: string; workspace?: string }) => {
      if (!options.ingestId || !options.sourceVersion || !options.workspace) {
        throw new Error("ingest-cleanup requires --ingest-id, --source-version, and --workspace");
      }

      const workspace = path.resolve(options.workspace);
      const registry = await JsonlIngestRegistry.open(path.join(workspace, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(workspace, registry);

      const sourceId = findSourceIdForVersion(registry, options.sourceVersion);
      if (!sourceId) {
        throw new Error(`No registry history found for source version "${options.sourceVersion}"`);
      }

      const stagedPath = findCanonicalStagedPathForVersion(registry, sourceId, options.sourceVersion);
      if (!stagedPath) {
        throw new Error(`No staged_path recorded for source version "${options.sourceVersion}"`);
      }

      const fromStatus = latestStatusFor(registry, sourceId, options.sourceVersion);
      if (!fromStatus) {
        throw new Error(`No recorded registry status for source version "${options.sourceVersion}"`);
      }

      const event = await coordinator.discardStagedSource({
        sourceId,
        sourceVersionId: options.sourceVersion,
        ingestId: options.ingestId,
        fromStatus,
        stagedPath,
        reason: "Discarded via ingest-cleanup CLI command",
      });

      io.stdout(
        JSON.stringify(
          {
            event_id: event.event_id,
            source_id: sourceId,
            source_version_id: options.sourceVersion,
            status: event.to_status,
          },
          null,
          2,
        ),
      );
    });

  try {
    cli.parse(argv, { run: false });
    await cli.runMatchedCommand();
  } catch (error) {
    io.stderr(formatError(error));
    exitCode = 1;
  }

  return exitCode;
}

async function createBuild(options: SourceOptions & { at?: string }): Promise<{
  catalog: ReturnType<typeof buildCatalog>;
  issues: ReturnType<typeof validateBundle>;
}> {
  const source = createSource(options);
  const bundle = await loadBundle(source, options.domainsRoot ?? "domains");
  const now = options.at ? new Date(options.at) : new Date();
  if (Number.isNaN(now.getTime())) {
    throw new Error(`Invalid build date: ${options.at}`);
  }
  const catalog = buildCatalog(bundle, now);
  const issues = validateBundle(bundle, catalog);
  return { catalog, issues };
}

function createSource(options: SourceOptions): KnowledgeSource {
  if (options.source) {
    return new LocalKnowledgeSource(path.resolve(options.source));
  }
  if (options.adoOrganization && options.adoProject && options.adoRepository) {
    const config: AzureDevOpsSourceConfig = {
      organization: options.adoOrganization,
      project: options.adoProject,
      repository: options.adoRepository,
      ref: options.adoRef ?? "refs/heads/main",
      allowedPaths: options.adoAllow ?? ["domains/**"],
    };
    return new CachingKnowledgeSource(new AzureDevOpsKnowledgeSource(config));
  }
  throw new Error("Configure either --source or all Azure DevOps source options");
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  process.exitCode = await runCli();
}
