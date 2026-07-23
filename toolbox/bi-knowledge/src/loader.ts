import path from "node:path";

import { parse as parseYaml } from "yaml";

import {
  domainManifestSchema,
  pageFrontmatterSchema,
  sectionNames,
  type DomainManifest,
  type KnowledgeSource,
  type PageFrontmatter,
  type SectionName,
  type SourceMetadata,
  type ValidationIssue,
} from "./contracts.js";
import { parseFrontmatter } from "./frontmatter.js";

export interface LoadedPage {
  domainId: string;
  section: SectionName;
  path: string;
  metadata: PageFrontmatter;
  body: string;
  rawContent: string;
  provenance: SourceMetadata;
}

export interface LoadedDomain {
  manifest: DomainManifest;
  path: string;
  overview: string;
  overviewProvenance: SourceMetadata;
  files: string[];
  pages: LoadedPage[];
}

export interface LoadedBundle {
  domains: LoadedDomain[];
  allFiles: string[];
  issues: ValidationIssue[];
  sourceRefOrCommit: string;
}

export async function loadBundle(source: KnowledgeSource, domainsRoot = "domains"): Promise<LoadedBundle> {
  const allFiles = await source.listFiles(domainsRoot);
  const manifestPaths = allFiles
    .filter((file) => /^domains\/[^/]+\/domain\.yaml$/i.test(file))
    .sort();
  const issues: ValidationIssue[] = [];
  const domains: LoadedDomain[] = [];
  let sourceRefOrCommit = "unknown";

  if (manifestPaths.length === 0) {
    issues.push({
      severity: "error",
      code: "no_domains",
      message: `No domain manifests were found below ${domainsRoot}`,
      path: domainsRoot,
    });
  }

  for (const manifestPath of manifestPaths) {
    const domainPath = path.posix.dirname(manifestPath);
    const folderId = path.posix.basename(domainPath);
    const domainFiles = allFiles.filter((file) => file.startsWith(`${domainPath}/`)).sort();
    try {
      const manifestFile = await source.getFile(manifestPath);
      sourceRefOrCommit = manifestFile.metadata.sourceRefOrCommit;
      const manifest = domainManifestSchema.parse(parseYaml(manifestFile.content));
      if (manifest.id !== folderId) {
        issues.push({
          severity: "error",
          code: "domain_folder_mismatch",
          message: `Domain manifest ID ${manifest.id} does not match folder ${folderId}`,
          path: manifestPath,
        });
      }

      const overviewPath = `${domainPath}/index.md`;
      const overviewFile = await source.getFile(overviewPath);
      const pages: LoadedPage[] = [];
      for (const filePath of domainFiles.filter((file) => file.endsWith(".md") && file !== overviewPath)) {
        const relative = path.posix.relative(domainPath, filePath);
        const section = relative.split("/")[0];
        if (!sectionNames.includes(section as SectionName)) {
          continue;
        }
        try {
          const file = await source.getFile(filePath);
          const parsed = parseFrontmatter(file.content, filePath);
          const metadata = pageFrontmatterSchema.parse(parsed.frontmatter);
          pages.push({
            domainId: manifest.id,
            section: section as SectionName,
            path: filePath,
            metadata,
            body: parsed.body,
            rawContent: file.content,
            provenance: file.metadata,
          });
        } catch (error) {
          issues.push(toLoadIssue(error, filePath, "invalid_page"));
        }
      }

      domains.push({
        manifest,
        path: domainPath,
        overview: overviewFile.content.replace(/\r\n/g, "\n").trim(),
        overviewProvenance: overviewFile.metadata,
        files: domainFiles,
        pages,
      });
    } catch (error) {
      issues.push(toLoadIssue(error, manifestPath, "invalid_domain"));
    }
  }

  return { domains, allFiles, issues, sourceRefOrCommit };
}

function toLoadIssue(error: unknown, filePath: string, code: string): ValidationIssue {
  return {
    severity: "error",
    code,
    message: error instanceof Error ? error.message : String(error),
    path: filePath,
  };
}
