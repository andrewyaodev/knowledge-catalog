import { randomUUID } from "node:crypto";

import type {
  CatalogBuild,
  CatalogDomain,
  CatalogPage,
  GapSignal,
  HeadingChunk,
  SectionName,
  FreshnessState,
} from "./contracts.js";
import type { GapStore } from "./gap-store.js";
import { compareOrdinal } from "./source.js";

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
  freshnessCounts: Record<FreshnessState, number>;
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
  supersededBy?: string;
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
        const identityVocabulary = new Set(
          tokenize(
            [
            domain.manifest.id,
            domain.manifest.title,
            ...domain.manifest.synonyms,
            ].join(" "),
          ),
        );
        const summaryVocabulary = new Set(tokenize(domain.manifest.summary));
        const identityMatches = queryTerms.filter((term) =>
          identityVocabulary.has(term),
        ).length;
        const summaryMatches = queryTerms.filter((term) =>
          summaryVocabulary.has(term),
        ).length;
        return {
          domain,
          score: identityMatches > 0 ? identityMatches * 2 + summaryMatches : 0,
        };
      })
      .filter(({ score }) => score > 0)
      .sort(
        (left, right) =>
          right.score - left.score ||
          compareOrdinal(left.domain.manifest.id, right.domain.manifest.id),
      );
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
    guidedPaths: string[];
    guidedSections: Array<{ section: SectionName; pageCount: number }>;
    warning?: string;
    truncated: boolean;
  } {
    const domain = this.requireDomain(domainSelector);
    const domainSummary = toDomainSummary(domain);
    const allGuidedPaths = extractGuidedPaths(domain.overview);
    const guidedSections = (["concepts", "processes", "rules", "events"] as const).map(
      (section) => ({
        section,
        pageCount: domain.pages.filter((page) => page.section === section).length,
      }),
    );
    const warning = freshnessWarning(domain.freshness);
    const guidedPaths: string[] = [];
    for (const guidedPath of allGuidedPaths) {
      const candidate = [...guidedPaths, guidedPath];
      if (
        estimateTokens(
          JSON.stringify({
            domain: domainSummary,
            guidedPaths: candidate,
            guidedSections,
            warning,
            overview: "",
            truncated: true,
          }),
        ) > this.tokenBudget
      ) {
        break;
      }
      guidedPaths.push(guidedPath);
    }
    const buildResponse = (overview: string, truncated: boolean) => ({
      domain: domainSummary,
      overview,
      guidedPaths,
      guidedSections,
      warning,
      truncated,
    });
    if (estimateTokens(JSON.stringify(buildResponse("", true))) >= this.tokenBudget) {
      throw new Error("Domain overview metadata exceeds the configured token budget");
    }
    const guidedPathsTruncated = guidedPaths.length < allGuidedPaths.length;
    const fullResponse = buildResponse(domain.overview, guidedPathsTruncated);
    if (estimateTokens(JSON.stringify(fullResponse)) <= this.tokenBudget) {
      return fullResponse;
    }
    let low = 0;
    let high = domain.overview.length;
    let boundedOverview = "...";
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const candidate = `${domain.overview.slice(0, middle)}...`;
      if (
        estimateTokens(JSON.stringify(buildResponse(candidate, true))) <=
        this.tokenBudget
      ) {
        boundedOverview = candidate;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return buildResponse(boundedOverview, true);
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
          compareOrdinal(left.page.metadata.title, right.page.metadata.title) ||
          compareOrdinal(
            left.page.metadata.knowledge_id,
            right.page.metadata.knowledge_id,
          ),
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
        warning: pageWarning(page),
        supersededBy: page.metadata.superseded_by,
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
      assertMetadataFits(
        {
          metadata: page.metadata,
          section: page.section,
          freshness: page.freshness,
          warning: pageWarning(page),
          truncated: false,
        },
        this.tokenBudget,
      );
      return {
        metadata: page.metadata,
        section: page.section,
        chunks: [],
        freshness: page.freshness,
        warning: pageWarning(page),
        truncated: false,
      };
    }

    const requested = headings.length
      ? page.chunks.filter((chunk) =>
          headings.some((heading) => normalize(chunk.heading) === normalize(heading)),
        )
      : page.chunks;
    const responseMetadata = {
      metadata: page.metadata,
      section: page.section,
      chunks: [],
      freshness: page.freshness,
      warning: pageWarning(page),
      truncated: false,
    };
    const metadataTokens = estimateTokens(JSON.stringify(responseMetadata));
    if (metadataTokens >= this.tokenBudget) {
      throw new Error(`Knowledge metadata for ${knowledgeId} exceeds the configured token budget`);
    }
    const { chunks, truncated } = fitChunks(
      requested,
      this.tokenBudget - metadataTokens,
    );
    return {
      metadata: page.metadata,
      section: page.section,
      chunks,
      freshness: page.freshness,
      warning: pageWarning(page),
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
    const allPages = this.catalog.domains.flatMap((candidateDomain) =>
      candidateDomain.pages.map((candidatePage) => ({ candidateDomain, candidatePage })),
    );
    const byId = new Map(
      allPages.map((entry) => [entry.candidatePage.metadata.knowledge_id, entry]),
    );
    const resolvedIds = new Set(
      [...requestedIds].map((requestedId) => {
        const requested = byId.get(requestedId)?.candidatePage;
        return requested?.metadata.superseded_by ?? requestedId;
      }),
    );
    return allPages
      .filter(({ candidatePage }) => resolvedIds.has(candidatePage.metadata.knowledge_id))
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

  public async reportGap(
    input: Omit<GapSignal, "gapId" | "recordedAt">,
  ): Promise<
    | { persisted: true; signal: GapSignal }
    | { persisted: false; signal: GapSignal; error: string }
  > {
    const signal: GapSignal = {
      ...input,
      gapId: randomUUID(),
      recordedAt: new Date().toISOString(),
    };
    if (!this.gapStore) {
      return { persisted: false, signal, error: "Gap recording is not configured" };
    }
    try {
      await this.gapStore.append(signal);
      return { persisted: true, signal };
    } catch (error) {
      return {
        persisted: false,
        signal,
        error: error instanceof Error ? error.message : String(error),
      };
    }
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
    const estimated = estimateTokens(JSON.stringify(chunk)) + 1;
    if (tokens + estimated > tokenBudget) {
      return { chunks: selected, truncated: true };
    }
    selected.push(chunk);
    tokens += estimated;
  }
  return { chunks: selected, truncated: false };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function assertMetadataFits(value: unknown, tokenBudget: number): void {
  if (estimateTokens(JSON.stringify(value)) > tokenBudget) {
    throw new Error("Knowledge metadata exceeds the configured token budget");
  }
}

function extractGuidedPaths(overview: string): string[] {
  const heading = /^##\s+Guided Investigation Paths\s*$/im.exec(overview);
  if (!heading) {
    return [];
  }
  const remainder = overview.slice((heading.index ?? 0) + heading[0].length);
  const nextHeading = remainder.search(/^##\s+/m);
  const section = nextHeading >= 0 ? remainder.slice(0, nextHeading) : remainder;
  return [...section.matchAll(/^\s*[-*]\s+(.+?)\s*$/gm)].map((match) => match[1] ?? "");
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

function pageWarning(page: CatalogPage): string | undefined {
  if (page.metadata.superseded_by) {
    return `This page is superseded by ${page.metadata.superseded_by}.`;
  }
  return freshnessWarning(page.freshness);
}

function toDomainSummary(domain: CatalogDomain): DomainSummary {
  const freshnessCounts: Record<FreshnessState, number> = {
    current: 0,
    due_soon: 0,
    stale: 0,
  };
  for (const page of domain.pages) {
    freshnessCounts[page.freshness] += 1;
  }
  return {
    id: domain.manifest.id,
    title: domain.manifest.title,
    summary: domain.manifest.summary,
    synonyms: domain.manifest.synonyms,
    owner: domain.manifest.owner,
    freshness: domain.freshness,
    freshnessCounts,
  };
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokenize(value: string): string[] {
  return [...new Set(normalize(value).split(/\s+/).filter((term) => term.length >= 2))];
}
