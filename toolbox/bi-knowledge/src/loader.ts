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
import { normalizeRelativePath } from "./source.js";

export interface LoadedPage {
  domainId: string;
  domainPath: string;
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
  textFiles: Array<{ path: string; content: string }>;
  issues: ValidationIssue[];
  sourceRefOrCommit: string;
}

export async function loadBundle(source: KnowledgeSource, domainsRoot = "domains"): Promise<LoadedBundle> {
  const normalizedDomainsRoot = normalizeRelativePath(domainsRoot);
  const allFiles = await source.listFiles(normalizedDomainsRoot);
  const escapedRoot = normalizedDomainsRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const manifestPaths = allFiles
    .filter((file) => new RegExp(`^${escapedRoot}/[^/]+/domain\\.yaml$`, "i").test(file))
    .sort();
  const issues: ValidationIssue[] = [];
  const domains: LoadedDomain[] = [];
  const textFiles: Array<{ path: string; content: string }> = [];
  const sourceFiles = new Map<string, Promise<Awaited<ReturnType<KnowledgeSource["getFile"]>>>>();
  const readSource = (filePath: string) => {
    const existing = sourceFiles.get(filePath);
    if (existing) {
      return existing;
    }
    const pending = source.getFile(filePath);
    sourceFiles.set(filePath, pending);
    return pending;
  };
  let sourceRefOrCommit = "unknown";

  if (manifestPaths.length === 0) {
    issues.push({
      severity: "error",
      code: "no_domains",
      message: `No domain manifests were found below ${normalizedDomainsRoot}`,
      path: normalizedDomainsRoot,
    });
  }

  const recognizedFiles = new Set<string>();
  for (const manifestPath of manifestPaths) {
    const domainPath = path.posix.dirname(manifestPath);
    for (const filePath of allFiles.filter((file) => file.startsWith(`${domainPath}/`))) {
      const relative = path.posix.relative(domainPath, filePath);
      const parts = relative.split("/");
      const section = parts[0];
      if (
        relative === "domain.yaml" ||
        relative === "index.md" ||
        (parts.length === 2 &&
          sectionNames.includes(section as SectionName) &&
          (parts[1] === ".keep" || parts[1]?.endsWith(".md")))
      ) {
        recognizedFiles.add(filePath);
      }
    }
  }
  for (const filePath of allFiles) {
    if (!recognizedFiles.has(filePath)) {
      issues.push({
        severity: "error",
        code: "unexpected_source_file",
        message: "File is outside the governed domain structure",
        path: filePath,
      });
    }
    try {
      const file = await readSource(filePath);
      sourceRefOrCommit =
        sourceRefOrCommit === "unknown" ? file.metadata.sourceRefOrCommit : sourceRefOrCommit;
      textFiles.push({ path: filePath, content: file.content });
    } catch (error) {
      issues.push(toLoadIssue(error, filePath, "source_read_error"));
    }
  }

  for (const manifestPath of manifestPaths) {
    const domainPath = path.posix.dirname(manifestPath);
    const folderId = path.posix.basename(domainPath);
    const domainFiles = allFiles.filter((file) => file.startsWith(`${domainPath}/`)).sort();
    try {
      const manifestFile = await readSource(manifestPath);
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
      const overviewFile = await readSource(overviewPath);
      const pages: LoadedPage[] = [];
      for (const filePath of domainFiles.filter((file) => {
        const relative = path.posix.relative(domainPath, file);
        const parts = relative.split("/");
        return (
          parts.length === 2 &&
          sectionNames.includes(parts[0] as SectionName) &&
          file.endsWith(".md")
        );
      })) {
        const relative = path.posix.relative(domainPath, filePath);
        const section = relative.split("/")[0];
        try {
          const file = await readSource(filePath);
          const parsed = parseFrontmatter(file.content, filePath);
          const metadata = pageFrontmatterSchema.parse(parsed.frontmatter);
          pages.push({
            domainId: manifest.id,
            domainPath,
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

  return { domains, allFiles, textFiles, issues, sourceRefOrCommit };
}

function toLoadIssue(error: unknown, filePath: string, code: string): ValidationIssue {
  return {
    severity: "error",
    code,
    message: error instanceof Error ? error.message : String(error),
    path: filePath,
  };
}
