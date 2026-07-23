import { randomUUID } from "node:crypto";

import type {
  CatalogBuild,
  CatalogDomain,
  CatalogPage,
  GapSignal,
  HeadingChunk,
  SectionName,
} from "./contracts.js";
import type { GapStore } from "./gap-store.js";

export interface RouterOptions {
  maxSearchHits?: number;
  maxRelated?: number;
  tokenBudget?: number;
}

export interface DomainSummary {
  id: string;
  title: string;
  summary: string;
  synonyms: string[];
  owner: string;
  freshness: string;
}

export interface SearchHit {
  knowledgeId: string;
  title: string;
  description: string;
  section: SectionName;
  type: string;
  score: number;
  snippet: string;
  freshness: string;
  warning?: string;
}

export type DomainResolution =
  | { status: "resolved"; domain: CatalogDomain }
  | { status: "ambiguous"; candidates: DomainSummary[] }
  | { status: "no_match"; candidates: DomainSummary[] };

export class DomainRouter {
  private readonly maxSearchHits: number;
  private readonly maxRelated: number;
  private readonly tokenBudget: number;

  public constructor(
    private readonly catalog: CatalogBuild,
    private readonly gapStore?: GapStore,
    options: RouterOptions = {},
  ) {
    this.maxSearchHits = options.maxSearchHits ?? 5;
    this.maxRelated = options.maxRelated ?? 5;
    this.tokenBudget = options.tokenBudget ?? 12_000;
  }

  public listDomains(): DomainSummary[] {
    return this.catalog.domains.map(toDomainSummary);
  }

  public resolveDomain(input: string): DomainResolution {
    const normalized = normalize(input);
    const exact = this.catalog.domains.filter((domain) => {
      const terms = [
        domain.manifest.id,
        domain.manifest.title,
        ...domain.manifest.synonyms,
      ].map(normalize);
      return terms.includes(normalized);
    });
    if (exact.length === 1) {
      return { status: "resolved", domain: exact[0] as CatalogDomain };
    }
    if (exact.length > 1) {
      return { status: "ambiguous", candidates: exact.map(toDomainSummary) };
    }

    const queryTerms = tokenize(input);
    const scored = this.catalog.domains
      .map((domain) => {
        const text = normalize(
          [
            domain.manifest.id,
            domain.manifest.title,
            domain.manifest.summary,
            ...domain.manifest.synonyms,
          ].join(" "),
        );
        return { domain, score: queryTerms.filter((term) => text.includes(term)).length };
      })
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || left.domain.manifest.id.localeCompare(right.domain.manifest.id));
    if (scored.length === 0) {
      return { status: "no_match", candidates: this.listDomains() };
    }
    const highest = scored[0]?.score ?? 0;
    const winners = scored.filter(({ score }) => score === highest).map(({ domain }) => domain);
    return winners.length === 1
      ? { status: "resolved", domain: winners[0] as CatalogDomain }
      : { status: "ambiguous", candidates: winners.map(toDomainSummary) };
  }

  public getDomainOverview(domainSelector: string): {
    domain: DomainSummary;
    overview: string;
    guidedSections: Array<{ section: SectionName; pageCount: number }>;
    warning?: string;
  } {
    const domain = this.requireDomain(domainSelector);
    return {
      domain: toDomainSummary(domain),
      overview: domain.overview,
      guidedSections: (["concepts", "processes", "rules", "events"] as const).map((section) => ({
        section,
        pageCount: domain.pages.filter((page) => page.section === section).length,
      })),
      warning: freshnessWarning(domain.freshness),
    };
  }

  public searchDomain(
    domainSelector: string,
    query: string,
    sections: SectionName[] = ["concepts", "processes", "rules", "events"],
    limit = this.maxSearchHits,
  ): SearchHit[] {
    const domain = this.requireDomain(domainSelector);
    const allowedSections = new Set<SectionName>(
      sections.filter((section) => section !== "references"),
    );
    const terms = tokenize(query);
    if (terms.length === 0) {
      throw new Error("Search query must contain at least one meaningful term");
    }

    return domain.pages
      .filter((page) => allowedSections.has(page.section))
      .map((page) => ({ page, score: scorePage(page, terms) }))
      .filter(({ score }) => score > 0)
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.page.metadata.title.localeCompare(right.page.metadata.title) ||
          left.page.metadata.knowledge_id.localeCompare(right.page.metadata.knowledge_id),
      )
      .slice(0, Math.min(Math.max(limit, 1), this.maxSearchHits))
      .map(({ page, score }) => ({
        knowledgeId: page.metadata.knowledge_id,
        title: page.metadata.title,
        description: page.metadata.description,
        section: page.section,
        type: page.metadata.type,
        score,
        snippet: bestSnippet(page, terms),
        freshness: page.freshness,
        warning: freshnessWarning(page.freshness),
      }));
  }

  public getConcept(
    domainSelector: string,
    knowledgeId: string,
    headings: string[] = [],
    includeSourceBody = false,
  ): {
    metadata: CatalogPage["metadata"];
    section: SectionName;
    chunks: HeadingChunk[];
    freshness: string;
    warning?: string;
    truncated: boolean;
  } {
    const domain = this.requireDomain(domainSelector);
    const page = domain.pages.find((candidate) => candidate.metadata.knowledge_id === knowledgeId);
    if (!page) {
      throw new Error(`Knowledge ID ${knowledgeId} does not exist in domain ${domain.manifest.id}`);
    }
    if (page.section === "references" && !includeSourceBody) {
      return {
        metadata: page.metadata,
        section: page.section,
        chunks: [],
        freshness: page.freshness,
        warning: freshnessWarning(page.freshness),
        truncated: false,
      };
    }

    const requested = headings.length
      ? page.chunks.filter((chunk) =>
          headings.some((heading) => normalize(chunk.heading) === normalize(heading)),
        )
      : page.chunks;
    const { chunks, truncated } = fitChunks(requested, this.tokenBudget);
    return {
      metadata: page.metadata,
      section: page.section,
      chunks,
      freshness: page.freshness,
      warning: freshnessWarning(page.freshness),
      truncated,
    };
  }

  public getRelated(
    domainSelector: string,
    knowledgeId: string,
    includeReferences = false,
  ): Array<{
    knowledgeId: string;
    title: string;
    domainId: string;
    section: SectionName;
    type: string;
    freshness: string;
  }> {
    const domain = this.requireDomain(domainSelector);
    const page = domain.pages.find((candidate) => candidate.metadata.knowledge_id === knowledgeId);
    if (!page) {
      throw new Error(`Knowledge ID ${knowledgeId} does not exist in domain ${domain.manifest.id}`);
    }
    const requestedIds = new Set([
      ...page.metadata.related,
      ...(includeReferences ? page.metadata.sources : []),
    ]);
    return this.catalog.domains
      .flatMap((candidateDomain) =>
        candidateDomain.pages.map((candidatePage) => ({ candidateDomain, candidatePage })),
      )
      .filter(({ candidatePage }) => requestedIds.has(candidatePage.metadata.knowledge_id))
      .filter(({ candidatePage }) => includeReferences || candidatePage.section !== "references")
      .slice(0, this.maxRelated)
      .map(({ candidateDomain, candidatePage }) => ({
        knowledgeId: candidatePage.metadata.knowledge_id,
        title: candidatePage.metadata.title,
        domainId: candidateDomain.manifest.id,
        section: candidatePage.section,
        type: candidatePage.metadata.type,
        freshness: candidatePage.freshness,
      }));
  }

  public async reportGap(input: Omit<GapSignal, "gapId" | "recordedAt">): Promise<GapSignal> {
    const signal: GapSignal = {
      ...input,
      gapId: randomUUID(),
      recordedAt: new Date().toISOString(),
    };
    if (!this.gapStore) {
      throw new Error("Gap recording is not configured");
    }
    await this.gapStore.append(signal);
    return signal;
  }

  private requireDomain(selector: string): CatalogDomain {
    const resolution = this.resolveDomain(selector);
    if (resolution.status === "resolved") {
      return resolution.domain;
    }
    if (resolution.status === "ambiguous") {
      throw new Error(
        `Domain selection is ambiguous. Choose one of: ${resolution.candidates.map((domain) => domain.id).join(", ")}`,
      );
    }
    throw new Error(
      `No domain matched "${selector}". Choose one of: ${resolution.candidates.map((domain) => domain.id).join(", ")}`,
    );
  }
}

function scorePage(page: CatalogPage, terms: string[]): number {
  const title = normalize(page.metadata.title);
  const description = normalize(page.metadata.description);
  const tags = normalize(page.metadata.tags.join(" "));
  const body = normalize(page.body);
  return terms.reduce((score, term) => {
    return (
      score +
      (title.includes(term) ? 8 : 0) +
      (tags.includes(term) ? 5 : 0) +
      (description.includes(term) ? 3 : 0) +
      Math.min(countOccurrences(body, term), 3)
    );
  }, 0);
}

function bestSnippet(page: CatalogPage, terms: string[]): string {
  const chunk =
    page.chunks.find((candidate) => terms.some((term) => normalize(candidate.text).includes(term))) ??
    page.chunks[0];
  const text = chunk?.text || page.metadata.description;
  return text.length <= 500 ? text : `${text.slice(0, 497)}...`;
}

function countOccurrences(text: string, term: string): number {
  let count = 0;
  let offset = 0;
  while ((offset = text.indexOf(term, offset)) >= 0) {
    count += 1;
    offset += term.length;
  }
  return count;
}

function fitChunks(chunks: HeadingChunk[], tokenBudget: number): { chunks: HeadingChunk[]; truncated: boolean } {
  const selected: HeadingChunk[] = [];
  let tokens = 0;
  for (const chunk of chunks) {
    const estimated = Math.max(1, Math.ceil((chunk.heading.length + chunk.text.length) / 4));
    if (tokens + estimated > tokenBudget) {
      return { chunks: selected, truncated: true };
    }
    selected.push(chunk);
    tokens += estimated;
  }
  return { chunks: selected, truncated: false };
}

function freshnessWarning(freshness: string): string | undefined {
  if (freshness === "stale") {
    return "This knowledge is overdue for domain review.";
  }
  if (freshness === "due_soon") {
    return "This knowledge is approaching its review deadline.";
  }
  return undefined;
}

function toDomainSummary(domain: CatalogDomain): DomainSummary {
  return {
    id: domain.manifest.id,
    title: domain.manifest.title,
    summary: domain.manifest.summary,
    synonyms: domain.manifest.synonyms,
    owner: domain.manifest.owner,
    freshness: domain.freshness,
  };
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokenize(value: string): string[] {
  return [...new Set(normalize(value).split(/\s+/).filter((term) => term.length >= 2))];
}
