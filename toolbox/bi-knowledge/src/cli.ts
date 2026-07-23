#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";

import { cac } from "cac";

import {
  AzureDevOpsKnowledgeSource,
  type AzureDevOpsSourceConfig,
} from "./ado-source.js";
import {
  AzureDevOpsWorkItemClient,
  type FreshnessReport,
} from "./ado-work-items.js";
import { buildCatalog } from "./catalog.js";
import type { KnowledgeSource } from "./contracts.js";
import { loadBundle } from "./loader.js";
import { startMcpServer } from "./mcp.js";
import { writeProjections } from "./projections.js";
import { CachingKnowledgeSource, LocalKnowledgeSource } from "./source.js";
import { validateBundle } from "./validator.js";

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

export async function runCli(argv = process.argv): Promise<void> {
  const cli = cac("bi-knowledge").version("0.1.0").help();

  const validate = cli.command("validate", "Validate a governed knowledge bundle");
  addSourceOptions(validate);
  validate.option("--at <iso-date>", "Validation time for freshness");
  validate.action(async (options: SourceOptions & { at?: string }) => {
    const result = await createBuild(options);
    console.log(JSON.stringify({ valid: !result.issues.some((issue) => issue.severity === "error"), issues: result.issues }, null, 2));
    if (result.issues.some((issue) => issue.severity === "error")) {
      process.exitCode = 1;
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
    console.log(JSON.stringify(output, null, 2));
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
        console.log(JSON.stringify(await client.syncFreshnessQueue(report), null, 2));
      },
    );

  try {
    cli.parse(argv, { run: false });
    await cli.runMatchedCommand();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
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

await runCli();
