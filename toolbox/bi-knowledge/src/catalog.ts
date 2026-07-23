import { createHash } from "node:crypto";

import type {
  CatalogBuild,
  CatalogDomain,
  CatalogPage,
  FreshnessState,
  HeadingChunk,
} from "./contracts.js";
import type { LoadedBundle, LoadedPage } from "./loader.js";

export function buildCatalog(bundle: LoadedBundle, now = new Date()): CatalogBuild {
  const domains: CatalogDomain[] = bundle.domains.map((domain) => {
    const pages = domain.pages.map((page) => toCatalogPage(page, domain.manifest.review_interval_days, now));
    return {
      manifest: domain.manifest,
      path: domain.path,
      overview: domain.overview,
      pages,
      freshness: aggregateFreshness(pages.map((page) => page.freshness)),
    };
  });

  return {
    schemaVersion: "1.0",
    generatedAt: now.toISOString(),
    sourceRefOrCommit: bundle.sourceRefOrCommit,
    domains,
    issues: [...bundle.issues],
  };
}

function toCatalogPage(page: LoadedPage, reviewIntervalDays: number, now: Date): CatalogPage {
  const reviewedAt = new Date(`${page.metadata.last_reviewed}T00:00:00Z`);
  const reviewDue = new Date(reviewedAt);
  reviewDue.setUTCDate(reviewDue.getUTCDate() + reviewIntervalDays);
  const warningStart = new Date(reviewDue);
  warningStart.setUTCDate(warningStart.getUTCDate() - 30);
  const freshness: FreshnessState =
    now > reviewDue ? "stale" : now >= warningStart ? "due_soon" : "current";

  const synonyms = page.metadata.tags.join(" ");
  return {
    domainId: page.domainId,
    section: page.section,
    path: page.path,
    metadata: page.metadata,
    body: page.body,
    searchableText: [
      page.metadata.title,
      page.metadata.description,
      synonyms,
      page.body,
    ]
      .join("\n")
      .toLowerCase(),
    chunks: chunkMarkdown(page.metadata.knowledge_id, page.body),
    freshness,
    reviewDueOn: reviewDue.toISOString().slice(0, 10),
    provenance: page.provenance,
  };
}

export function chunkMarkdown(knowledgeId: string, body: string): HeadingChunk[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const chunks: HeadingChunk[] = [];
  let heading = "Overview";
  let level = 1;
  let content: string[] = [];

  const flush = (): void => {
    const text = content.join("\n").trim();
    if (text.length === 0 && chunks.length > 0) {
      content = [];
      return;
    }
    const ordinal = chunks.length;
    const hash = createHash("sha256")
      .update(`${knowledgeId}\n${heading}\n${ordinal}`)
      .digest("hex")
      .slice(0, 12);
    chunks.push({
      id: `${knowledgeId}#${hash}`,
      heading,
      level,
      text,
      ordinal,
    });
    content = [];
  };

  for (const line of lines) {
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (match) {
      if (content.length > 0 || chunks.length > 0) {
        flush();
      }
      level = match[1]?.length ?? 1;
      heading = match[2] ?? "Untitled";
    } else {
      content.push(line);
    }
  }
  flush();
  return chunks;
}

function aggregateFreshness(states: FreshnessState[]): FreshnessState {
  if (states.includes("stale")) {
    return "stale";
  }
  if (states.includes("due_soon")) {
    return "due_soon";
  }
  return "current";
}
