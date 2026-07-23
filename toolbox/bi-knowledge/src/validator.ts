import path from "node:path";

import {
  allowedTypesBySection,
  sectionNames,
  type CatalogBuild,
  type ValidationIssue,
} from "./contracts.js";
import type { LoadedBundle, LoadedDomain, LoadedPage } from "./loader.js";
import { scanUnsafeContent, type SafetyConfig, defaultSafetyConfig } from "./safety.js";

const requiredOverviewHeadings = [
  "Business Overview",
  "Key Concepts",
  "Business Processes",
  "Business Rules / Caveats",
  "Key Business Events",
  "References",
] as const;

const generatedNames = new Set([
  ".order",
  "catalog.json",
  "validation-report.json",
  "freshness-report.json",
]);

export function validateBundle(
  bundle: LoadedBundle,
  catalog: CatalogBuild,
  safetyConfig: SafetyConfig = defaultSafetyConfig,
): ValidationIssue[] {
  const issues = [...bundle.issues];
  const pages = bundle.domains.flatMap((domain) => domain.pages);
  const byId = new Map<string, LoadedPage>();
  const paths = new Set(bundle.allFiles);
  const aliases = new Map<string, string>();

  for (const filePath of bundle.allFiles) {
    if (generatedNames.has(path.posix.basename(filePath))) {
      issues.push(error("generated_file_in_source", "Generated artifacts cannot be committed to source", filePath));
    }
  }

  for (const domain of bundle.domains) {
    validateDomainShape(domain, issues);
    issues.push(...scanUnsafeContent(domain.overview, `${domain.path}/index.md`, safetyConfig));
    validateInternalLinks(domain.overview, `${domain.path}/index.md`, paths, issues);
  }

  for (const page of pages) {
    const existing = byId.get(page.metadata.knowledge_id);
    if (existing) {
      issues.push(
        error(
          "duplicate_knowledge_id",
          `Knowledge ID is already used by ${existing.path}`,
          page.path,
          page.metadata.knowledge_id,
        ),
      );
    } else {
      byId.set(page.metadata.knowledge_id, page);
    }

    for (const alias of page.metadata.aliases) {
      const normalizedAlias = normalizeAlias(page, alias);
      const aliasOwner = aliases.get(normalizedAlias);
      if (aliasOwner || paths.has(normalizedAlias)) {
        issues.push(
          error(
            "duplicate_alias",
            `Alias ${alias} conflicts with ${aliasOwner ?? normalizedAlias}`,
            page.path,
            page.metadata.knowledge_id,
          ),
        );
      } else {
        aliases.set(normalizedAlias, page.metadata.knowledge_id);
      }
    }

    if (!allowedTypesBySection[page.section].includes(page.metadata.type)) {
      issues.push(
        error(
          "section_type_mismatch",
          `Type ${page.metadata.type} is not allowed in ${page.section}`,
          page.path,
          page.metadata.knowledge_id,
        ),
      );
    }
    issues.push(...scanUnsafeContent(page.rawContent, page.path, safetyConfig));
    validateInternalLinks(page.body, page.path, paths, issues, page.metadata.knowledge_id);
    if (page.rawContent.length > 30_000) {
      issues.push(warning("oversized_page", "Page exceeds 30,000 characters", page.path, page.metadata.knowledge_id));
    }
  }

  for (const page of pages) {
    for (const relatedId of page.metadata.related) {
      if (!byId.has(relatedId)) {
        issues.push(error("unresolved_related", `Related knowledge ID does not exist: ${relatedId}`, page.path, page.metadata.knowledge_id));
      }
    }
    for (const sourceId of page.metadata.sources) {
      const source = byId.get(sourceId);
      if (!source || source.metadata.type !== "source-reference") {
        issues.push(error("unresolved_source", `Source reference does not exist: ${sourceId}`, page.path, page.metadata.knowledge_id));
      }
    }
    if (page.metadata.superseded_by) {
      const replacement = byId.get(page.metadata.superseded_by);
      if (!replacement || replacement.metadata.knowledge_id === page.metadata.knowledge_id) {
        issues.push(error("invalid_supersession", `Superseding knowledge ID does not exist or is self-referential: ${page.metadata.superseded_by}`, page.path, page.metadata.knowledge_id));
      }
    }
  }

  for (const domain of catalog.domains) {
    for (const page of domain.pages) {
      if (page.freshness === "stale") {
        issues.push(warning("stale_review", `Review was due on ${page.reviewDueOn}`, page.path, page.metadata.knowledge_id));
      } else if (page.freshness === "due_soon") {
        issues.push(warning("review_due_soon", `Review is due on ${page.reviewDueOn}`, page.path, page.metadata.knowledge_id));
      }
    }
  }

  return issues.sort(compareIssues);
}

function validateDomainShape(domain: LoadedDomain, issues: ValidationIssue[]): void {
  for (const section of sectionNames) {
    if (!domain.files.some((file) => file.startsWith(`${domain.path}/${section}/`))) {
      issues.push(error("missing_section", `Required section directory is missing or empty: ${section}`, domain.path));
    }
  }
  const headings = new Set(
    [...domain.overview.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((match) => match[1]?.trim()),
  );
  for (const heading of requiredOverviewHeadings) {
    if (!headings.has(heading)) {
      issues.push(error("missing_overview_heading", `Domain overview is missing heading: ${heading}`, `${domain.path}/index.md`));
    }
  }
  const duplicateTitles = new Map<string, string>();
  for (const page of domain.pages) {
    const normalized = page.metadata.title.trim().toLowerCase();
    const existing = duplicateTitles.get(normalized);
    if (existing) {
      issues.push(warning("duplicate_title", `Title may duplicate ${existing}`, page.path, page.metadata.knowledge_id));
    } else {
      duplicateTitles.set(normalized, page.path);
    }
  }
}

function validateInternalLinks(
  markdown: string,
  sourcePath: string,
  knownPaths: Set<string>,
  issues: ValidationIssue[],
  knowledgeId?: string,
): void {
  const links = [...markdown.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1] ?? "");
  for (const target of links) {
    if (/^(?:https?:|mailto:|#)/i.test(target)) {
      continue;
    }
    const withoutAnchor = decodeURIComponent(target.split("#", 1)[0] ?? "");
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), withoutAnchor));
    if (!knownPaths.has(resolved)) {
      issues.push(error("broken_internal_link", `Internal Markdown link does not resolve: ${target}`, sourcePath, knowledgeId));
    }
  }
}

function normalizeAlias(page: LoadedPage, alias: string): string {
  const domainRoot = page.path.split("/").slice(0, 2).join("/");
  return path.posix.normalize(path.posix.join(domainRoot, alias));
}

function error(code: string, message: string, sourcePath?: string, knowledgeId?: string): ValidationIssue {
  return { severity: "error", code, message, path: sourcePath, knowledgeId };
}

function warning(code: string, message: string, sourcePath?: string, knowledgeId?: string): ValidationIssue {
  return { severity: "warning", code, message, path: sourcePath, knowledgeId };
}

function compareIssues(left: ValidationIssue, right: ValidationIssue): number {
  return (
    left.severity.localeCompare(right.severity) ||
    (left.path ?? "").localeCompare(right.path ?? "") ||
    left.code.localeCompare(right.code)
  );
}
