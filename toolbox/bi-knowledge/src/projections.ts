import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";

import {
  sectionNames,
  type CatalogBuild,
  type CatalogDomain,
  type CatalogPage,
  type SectionName,
  type ValidationIssue,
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
  domainsRoot: string;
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
    await renderCompiledDomains(catalog, path.join(tempRoot, "domains"));
    const wikiPaths = buildWikiPathMap(catalog);
    await renderWiki(catalog, wikiRoot, wikiPaths);
    await verifyProjection(tempRoot, catalog, wikiPaths);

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
    domainsRoot: path.join(resolvedOutput, "domains"),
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

async function renderCompiledDomains(catalog: CatalogBuild, domainsRoot: string): Promise<void> {
  await mkdir(domainsRoot, { recursive: true });
  const outputOwners = new Map<string, string>();

  for (const domain of catalog.domains) {
    const domainRoot = path.join(domainsRoot, domain.manifest.id);
    await mkdir(domainRoot, { recursive: true });
    await writeFile(path.join(domainRoot, "domain.yaml"), stringifyYaml(domain.manifest), "utf8");
    await writeFile(path.join(domainRoot, "index.md"), `${domain.overview.trimEnd()}\n`, "utf8");

    for (const section of sectionNames) {
      await mkdir(path.join(domainRoot, section), { recursive: true });
    }

    for (const page of domain.pages) {
      const relativePath = compiledPageRelativePath(domain, page);
      const collisionKey = `${domain.manifest.id}/${relativePath}`.toLowerCase();
      const owner = outputOwners.get(collisionKey);
      if (owner) {
        throw new Error(
          `Compiled domain path collision: ${page.path} and ${owner} both map to ${collisionKey}`,
        );
      }
      outputOwners.set(collisionKey, page.path);

      const destination = path.join(domainRoot, ...relativePath.split("/"));
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, serializeCompiledPage(page), "utf8");
    }
  }
}

function compiledPageRelativePath(domain: CatalogDomain, page: CatalogPage): string {
  const relativePath = path.posix.relative(domain.path, page.path);
  if (
    relativePath === "" ||
    relativePath === ".." ||
    relativePath.startsWith("../") ||
    path.posix.isAbsolute(relativePath)
  ) {
    throw new Error(`Governed page is outside its domain: ${page.path}`);
  }
  if (relativePath.split("/", 1)[0] !== page.section) {
    throw new Error(`Governed page section does not match its path: ${page.path}`);
  }
  return relativePath;
}

function serializeCompiledPage(page: CatalogPage): string {
  const yaml = stringifyYaml(page.metadata).trimEnd();
  return `---\n${yaml}\n---\n\n${page.body.trimEnd()}\n`;
}

async function renderWiki(
  catalog: CatalogBuild,
  wikiRoot: string,
  wikiPaths: ReadonlyMap<string, string>,
): Promise<void> {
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
    await renderDomain(domain, businessDomainsRoot, wikiPaths);
  }
}

async function renderDomain(
  domain: CatalogDomain,
  businessDomainsRoot: string,
  wikiPaths: ReadonlyMap<string, string>,
): Promise<void> {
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
  const overviewSourcePath = `${domain.path}/index.md`;
  const overviewOutputPath = requiredWikiPath(wikiPaths, overviewSourcePath);
  await writeFile(
    path.join(domainRoot, "Overview.md"),
    [
      renderBanner(domain.manifest.owner, domain.freshness, undefined),
      `**Path:** Business Domains / ${domain.manifest.title}`,
      "",
      rewriteInternalLinks(
        domain.overview,
        overviewSourcePath,
        overviewOutputPath,
        wikiPaths,
      ),
      "",
    ].join("\n"),
    "utf8",
  );

  for (const section of ["concepts", "processes", "rules", "events"] as const) {
    await renderSection(domain, section, domainRoot, wikiPaths);
  }
  await renderReferences(domain, domainRoot);
}

async function renderSection(
  domain: CatalogDomain,
  section: Exclude<SectionName, "references">,
  domainRoot: string,
  wikiPaths: ReadonlyMap<string, string>,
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
    const outputPath = requiredWikiPath(wikiPaths, page.path);
    const supersession = page.metadata.superseded_by
      ? `> **Superseded:** Use \`${page.metadata.superseded_by}\` for current guidance.`
      : undefined;
    const content = [
      renderBanner(page.metadata.owner, page.freshness, page.reviewDueOn),
      ...(supersession ? [supersession] : []),
      `**Path:** Business Domains / ${domain.manifest.title} / ${sectionLabels[section].replace(/-/g, " ")}`,
      "",
      rewriteInternalLinks(page.body, page.path, outputPath, wikiPaths),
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

function buildWikiPathMap(catalog: CatalogBuild): Map<string, string> {
  const result = new Map<string, string>();
  const outputOwners = new Map<string, string>();
  for (const domain of catalog.domains) {
    const domainOutput = `Business-Domains/${domain.manifest.id}`;
    result.set(`${domain.path}/index.md`, `${domainOutput}/Overview.md`);
    for (const page of domain.pages) {
      const outputPath =
        page.section === "references"
          ? `${domainOutput}/${sectionLabels.references}.md`
          : `${domainOutput}/${sectionLabels[page.section]}/${pageFileStem(page)}.md`;
      if (page.section !== "references") {
        const collisionKey = outputPath.toLowerCase();
        const owner = outputOwners.get(collisionKey);
        if (owner) {
          throw new Error(
            `Wiki projection path collision: ${page.path} and ${owner} both map to ${outputPath}`,
          );
        }
        outputOwners.set(collisionKey, page.path);
      }
      result.set(page.path, outputPath);
    }
  }
  return result;
}

function requiredWikiPath(paths: ReadonlyMap<string, string>, sourcePath: string): string {
  const outputPath = paths.get(sourcePath);
  if (!outputPath) {
    throw new Error(`No Wiki projection path exists for ${sourcePath}`);
  }
  return outputPath;
}

function rewriteInternalLinks(
  markdown: string,
  sourcePath: string,
  outputPath: string,
  wikiPaths: ReadonlyMap<string, string>,
): string {
  return markdown.replace(/(!?\[[^\]]*]\()([^)]+)(\))/g, (full, opening, rawTarget, closing) => {
    const parsed = /^(\S+)(\s+(?:"[^"]*"|'[^']*'))?$/.exec(String(rawTarget).trim());
    const target = parsed?.[1];
    if (!target || /^(?:https?:|mailto:|#)/i.test(target)) {
      return full;
    }
    const hashIndex = target.indexOf("#");
    const rawPath = hashIndex >= 0 ? target.slice(0, hashIndex) : target;
    const anchor = hashIndex >= 0 ? target.slice(hashIndex) : "";
    const decoded = decodeURIComponent(rawPath);
    const resolvedSource = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePath), decoded),
    );
    const targetOutput = wikiPaths.get(resolvedSource);
    if (!targetOutput) {
      throw new Error(`Internal link ${target} from ${sourcePath} has no Wiki projection`);
    }
    const relativeOutput =
      path.posix.relative(path.posix.dirname(outputPath), targetOutput) ||
      path.posix.basename(targetOutput);
    const encodedOutput = relativeOutput
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `${opening}${encodedOutput}${anchor}${parsed?.[2] ?? ""}${closing}`;
  });
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function verifyProjection(
  tempRoot: string,
  catalog: CatalogBuild,
  wikiPaths: ReadonlyMap<string, string>,
): Promise<void> {
  const parsed = JSON.parse(await readFile(path.join(tempRoot, "catalog.json"), "utf8")) as CatalogBuild;
  if (parsed.schemaVersion !== "1.0" || parsed.domains.length !== catalog.domains.length) {
    throw new Error("Generated catalog failed structural verification");
  }

  await verifyCompiledDomains(path.join(tempRoot, "domains"), catalog);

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
  const wikiRoot = path.join(tempRoot, "wiki");
  const expectedPagePaths = new Set(
    catalog.domains.flatMap((domain) => [
      requiredWikiPath(wikiPaths, `${domain.path}/index.md`),
      ...domain.pages
        .filter((page) => page.section !== "references")
        .map((page) => requiredWikiPath(wikiPaths, page.path)),
    ]),
  );
  const expectedCount =
    catalog.domains.length +
    catalog.domains.reduce(
      (count, domain) =>
        count + domain.pages.filter((page) => page.section !== "references").length,
      0,
    );
  if (expectedPagePaths.size !== expectedCount) {
    throw new Error("Generated Wiki does not contain one unique page per governed source page");
  }
  for (const outputPath of expectedPagePaths) {
    await access(path.join(wikiRoot, ...outputPath.split("/")));
  }
  await verifyWikiLinks(wikiRoot, markdownFiles);
}

async function verifyCompiledDomains(domainsRoot: string, catalog: CatalogBuild): Promise<void> {
  const markdownFiles = await listFiles(domainsRoot);
  const expectedCount =
    catalog.domains.length +
    catalog.domains.reduce((count, domain) => count + domain.pages.length, 0);
  if (markdownFiles.length !== expectedCount) {
    throw new Error(
      `Compiled domains contain ${markdownFiles.length} Markdown pages; expected ${expectedCount}`,
    );
  }

  for (const domain of catalog.domains) {
    const domainRoot = path.join(domainsRoot, domain.manifest.id);
    const manifest = await readFile(path.join(domainRoot, "domain.yaml"), "utf8");
    if (manifest !== stringifyYaml(domain.manifest)) {
      throw new Error(`Compiled domain manifest failed verification: ${domain.manifest.id}`);
    }
    const overview = await readFile(path.join(domainRoot, "index.md"), "utf8");
    if (overview !== `${domain.overview.trimEnd()}\n`) {
      throw new Error(`Compiled domain overview failed verification: ${domain.manifest.id}`);
    }

    for (const page of domain.pages) {
      const relativePath = compiledPageRelativePath(domain, page);
      const destination = path.join(domainRoot, ...relativePath.split("/"));
      if ((await readFile(destination, "utf8")) !== serializeCompiledPage(page)) {
        throw new Error(`Compiled domain page failed verification: ${page.path}`);
      }
    }
  }
}

async function verifyWikiLinks(wikiRoot: string, markdownFiles: string[]): Promise<void> {
  const relativeFiles = new Set(
    markdownFiles.map((filePath) => path.relative(wikiRoot, filePath).replace(/\\/g, "/")),
  );
  for (const filePath of markdownFiles) {
    const source = path.relative(wikiRoot, filePath).replace(/\\/g, "/");
    const content = await readFile(filePath, "utf8");
    for (const match of content.matchAll(/!?\[[^\]]*]\(([^)]+)\)/g)) {
      const parsed = /^(\S+)/.exec((match[1] ?? "").trim());
      const target = parsed?.[1];
      if (!target || /^(?:https?:|mailto:|#)/i.test(target)) {
        continue;
      }
      const rawPath = target.split("#", 1)[0] ?? "";
      const resolved = path.posix.normalize(
        path.posix.join(path.posix.dirname(source), decodeURIComponent(rawPath)),
      );
      if (!relativeFiles.has(resolved)) {
        throw new Error(`Generated Wiki link does not resolve: ${source} -> ${target}`);
      }
    }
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
