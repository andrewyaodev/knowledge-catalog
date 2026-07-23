import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  CatalogBuild,
  CatalogDomain,
  CatalogPage,
  SectionName,
  ValidationIssue,
} from "./contracts.js";

const sectionLabels: Readonly<Record<SectionName, string>> = {
  concepts: "Key-Concepts",
  processes: "Business-Processes",
  rules: "Business-Rules-Caveats",
  events: "Key-Business-Events",
  references: "References",
};

export interface ProjectionResult {
  outputRoot: string;
  catalogPath: string;
  validationReportPath: string;
  freshnessReportPath: string;
  wikiRoot: string;
}

export async function writeProjections(
  catalog: CatalogBuild,
  issues: ValidationIssue[],
  outputRoot: string,
): Promise<ProjectionResult> {
  const errors = issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) {
    throw new Error(`Projection blocked by ${errors.length} validation error(s)`);
  }

  const resolvedOutput = path.resolve(outputRoot);
  const tempRoot = `${resolvedOutput}.tmp-${randomUUID()}`;
  await rm(tempRoot, { recursive: true, force: true });
  await mkdir(tempRoot, { recursive: true });

  try {
    const wikiRoot = path.join(tempRoot, "wiki");
    await mkdir(wikiRoot, { recursive: true });
    await writeJson(path.join(tempRoot, "catalog.json"), { ...catalog, issues });
    await writeJson(path.join(tempRoot, "validation-report.json"), buildValidationReport(issues));
    await writeJson(path.join(tempRoot, "freshness-report.json"), buildFreshnessReport(catalog));
    await renderWiki(catalog, wikiRoot);
    await verifyProjection(tempRoot, catalog);

    await rm(resolvedOutput, { recursive: true, force: true });
    await rename(tempRoot, resolvedOutput);
  } catch (error) {
    await rm(tempRoot, { recursive: true, force: true });
    throw error;
  }

  return {
    outputRoot: resolvedOutput,
    catalogPath: path.join(resolvedOutput, "catalog.json"),
    validationReportPath: path.join(resolvedOutput, "validation-report.json"),
    freshnessReportPath: path.join(resolvedOutput, "freshness-report.json"),
    wikiRoot: path.join(resolvedOutput, "wiki"),
  };
}

function buildValidationReport(issues: ValidationIssue[]): object {
  return {
    valid: !issues.some((issue) => issue.severity === "error"),
    errorCount: issues.filter((issue) => issue.severity === "error").length,
    warningCount: issues.filter((issue) => issue.severity === "warning").length,
    issues,
  };
}

export function buildFreshnessReport(catalog: CatalogBuild): object {
  return {
    generatedAt: catalog.generatedAt,
    sourceRefOrCommit: catalog.sourceRefOrCommit,
    domains: catalog.domains
      .map((domain) => {
        const duePages = domain.pages
          .filter((page) => page.freshness !== "current")
          .map((page) => ({
            knowledgeId: page.metadata.knowledge_id,
            title: page.metadata.title,
            path: page.path,
            owner: page.metadata.owner,
            freshness: page.freshness,
            reviewDueOn: page.reviewDueOn,
          }));
        return {
          domainId: domain.manifest.id,
          domainTitle: domain.manifest.title,
          owner: domain.manifest.owner,
          reviewers: domain.manifest.reviewers,
          freshness: domain.freshness,
          duePages,
        };
      })
      .filter((domain) => domain.duePages.length > 0),
  };
}

async function renderWiki(catalog: CatalogBuild, wikiRoot: string): Promise<void> {
  const businessDomainsRoot = path.join(wikiRoot, "Business-Domains");
  await mkdir(businessDomainsRoot, { recursive: true });
  await writeFile(path.join(wikiRoot, ".order"), "Business-Domains\n", "utf8");
  await writeFile(
    path.join(businessDomainsRoot, ".order"),
    `${catalog.domains.map((domain) => domain.manifest.id).join("\n")}\n`,
    "utf8",
  );
  await writeFile(
    path.join(businessDomainsRoot, "index.md"),
    `# Business Domains\n\n${catalog.domains
      .map((domain) => `- [${domain.manifest.title}](${domain.manifest.id}/Overview.md)`)
      .join("\n")}\n`,
    "utf8",
  );

  for (const domain of catalog.domains) {
    await renderDomain(domain, businessDomainsRoot);
  }
}

async function renderDomain(domain: CatalogDomain, businessDomainsRoot: string): Promise<void> {
  const domainRoot = path.join(businessDomainsRoot, domain.manifest.id);
  await mkdir(domainRoot, { recursive: true });
  const order = [
    "Overview",
    sectionLabels.concepts,
    sectionLabels.processes,
    sectionLabels.rules,
    sectionLabels.events,
    sectionLabels.references,
  ];
  await writeFile(path.join(domainRoot, ".order"), `${order.join("\n")}\n`, "utf8");
  await writeFile(
    path.join(domainRoot, "Overview.md"),
    [
      renderBanner(domain.manifest.owner, domain.freshness, undefined),
      `**Path:** Business Domains / ${domain.manifest.title}`,
      "",
      domain.overview,
      "",
    ].join("\n"),
    "utf8",
  );

  for (const section of ["concepts", "processes", "rules", "events"] as const) {
    await renderSection(domain, section, domainRoot);
  }
  await renderReferences(domain, domainRoot);
}

async function renderSection(
  domain: CatalogDomain,
  section: Exclude<SectionName, "references">,
  domainRoot: string,
): Promise<void> {
  const sectionRoot = path.join(domainRoot, sectionLabels[section]);
  const pages = domain.pages.filter((page) => page.section === section);
  await mkdir(sectionRoot, { recursive: true });
  await writeFile(
    path.join(sectionRoot, ".order"),
    `${pages.map((page) => pageFileStem(page)).join("\n")}\n`,
    "utf8",
  );
  for (const page of pages) {
    const content = [
      renderBanner(page.metadata.owner, page.freshness, page.reviewDueOn),
      `**Path:** Business Domains / ${domain.manifest.title} / ${sectionLabels[section].replace(/-/g, " ")}`,
      "",
      page.body,
      "",
    ].join("\n");
    await writeFile(path.join(sectionRoot, `${pageFileStem(page)}.md`), content, "utf8");
  }
}

async function renderReferences(domain: CatalogDomain, domainRoot: string): Promise<void> {
  const references = domain.pages.filter((page) => page.section === "references");
  const lines = references.map((page) => {
    const metadata = page.metadata.type === "source-reference" ? page.metadata : undefined;
    return metadata
      ? `- [${metadata.title}](${metadata.source_url}) — captured ${metadata.captured_on}; ${metadata.classification}`
      : `- ${page.metadata.title}`;
  });
  await writeFile(
    path.join(domainRoot, `${sectionLabels.references}.md`),
    [
      `# References`,
      "",
      `**Path:** Business Domains / ${domain.manifest.title} / References`,
      "",
      "Reference excerpts are retained in the governed source and retrieval catalog, not normal Wiki navigation.",
      "",
      ...lines,
      "",
    ].join("\n"),
    "utf8",
  );
}

function renderBanner(owner: string, freshness: string, reviewDueOn?: string): string {
  const due = reviewDueOn ? ` | Review due: ${reviewDueOn}` : "";
  return `> Owner: ${owner} | Freshness: **${freshness}**${due}`;
}

function pageFileStem(page: CatalogPage): string {
  return path.posix.basename(page.path, ".md");
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function verifyProjection(tempRoot: string, catalog: CatalogBuild): Promise<void> {
  const parsed = JSON.parse(await readFile(path.join(tempRoot, "catalog.json"), "utf8")) as CatalogBuild;
  if (parsed.schemaVersion !== "1.0" || parsed.domains.length !== catalog.domains.length) {
    throw new Error("Generated catalog failed structural verification");
  }

  const markdownFiles = await listFiles(path.join(tempRoot, "wiki"));
  if (markdownFiles.length === 0) {
    throw new Error("Generated Wiki contains no Markdown pages");
  }
  for (const filePath of markdownFiles) {
    const content = await readFile(filePath, "utf8");
    if (content.startsWith("---\n")) {
      throw new Error(`Generated Wiki leaked source frontmatter: ${filePath}`);
    }
  }
  for (const domain of catalog.domains) {
    await access(path.join(tempRoot, "wiki", "Business-Domains", domain.manifest.id, "Overview.md"));
  }
}

async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        files.push(absolute);
      }
    }
  };
  await visit(root);
  return files.sort();
}
