import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { buildCatalog } from "../src/catalog.js";
import type { CatalogBuild } from "../src/contracts.js";
import { JsonlGapStore, type GapStore } from "../src/gap-store.js";
import { loadBundle } from "../src/loader.js";
import { DomainRouter } from "../src/router.js";
import { LocalKnowledgeSource } from "../src/source.js";

const fixtureRoot = path.resolve(import.meta.dir, "fixtures/valid");
const cleanup: string[] = [];

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function createCatalog(now = "2026-07-24T00:00:00Z"): Promise<CatalogBuild> {
  const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot, "fixture-ref"));
  return buildCatalog(bundle, new Date(now));
}

describe("domain selection gate", () => {
  test("resolves exact IDs and synonyms before loading content", async () => {
    const router = new DomainRouter(await createCatalog());
    expect(router.resolveDomain("support").status).toBe("resolved");
    expect(router.resolveDomain("port").status).toBe("no_match");
    expect(router.resolveDomain("business").status).toBe("no_match");
    expect(router.getDomainOverview("customer-support").domain.id).toBe("customer-support");
    expect(() => router.getDomainOverview("unknown")).toThrow("No domain matched");
  });

  test("refuses ambiguous selections", async () => {
    const catalog = await createCatalog();
    catalog.domains.push({
      ...catalog.domains[0]!,
      manifest: {
        ...catalog.domains[0]!.manifest,
        id: "field-support",
        title: "Field Support",
        synonyms: ["support"],
      },
      path: "domains/field-support",
    });
    const router = new DomainRouter(catalog);
    expect(router.resolveDomain("support").status).toBe("ambiguous");
    expect(() => router.searchDomain("support", "active cases")).toThrow("ambiguous");
  });
});

describe("bounded domain retrieval", () => {
  test("searches within a selected domain and section", async () => {
    const router = new DomainRouter(await createCatalog());
    const hits = router.searchDomain("support", "trial tenant", ["rules"], 50);

    expect(hits.length).toBeLessThanOrEqual(5);
    expect(hits[0]?.section).toBe("rules");
    expect(hits.some((hit) => hit.knowledgeId === "support.rule.exclude-trials")).toBe(true);
    expect(hits.every((hit) => hit.type !== "source-reference")).toBe(true);
  });

  test("uses ordinal ordering before truncating equal-score search results", async () => {
    const catalog = await createCatalog();
    const sourcePage = catalog.domains[0]!.pages.find(
      (page) => page.metadata.knowledge_id === "support.concept.active-case",
    )!;
    catalog.domains[0]!.pages = [
      {
        ...sourcePage,
        metadata: {
          ...sourcePage.metadata,
          knowledge_id: "support.concept.underscore",
          title: "_Zeta",
        },
      },
      {
        ...sourcePage,
        metadata: {
          ...sourcePage.metadata,
          knowledge_id: "support.concept.digit",
          title: "1 Alpha",
        },
      },
    ];

    const hits = new DomainRouter(catalog).searchDomain(
      "support",
      "active case",
      ["concepts"],
      1,
    );

    expect(hits.map((hit) => hit.knowledgeId)).toEqual([
      "support.concept.digit",
    ]);
  });

  test("loads requested headings under the token budget and hides reference bodies", async () => {
    const catalog = await createCatalog();
    const activeCase = catalog.domains[0]!.pages.find(
      (page) => page.metadata.knowledge_id === "support.concept.active-case",
    )!;
    activeCase.chunks.push({
      id: "oversized",
      heading: "Oversized evidence",
      level: 2,
      text: "x".repeat(5_000),
      ordinal: activeCase.chunks.length,
    });
    const router = new DomainRouter(catalog, undefined, { tokenBudget: 500 });
    const concept = router.getConcept("customer-support", "support.concept.active-case");
    const reference = router.getConcept("customer-support", "source:support-policy");

    expect(concept.truncated).toBe(true);
    expect(concept.chunks.length).toBeLessThan(
      activeCase.chunks.length,
    );
    expect(JSON.stringify(concept).length).toBeLessThanOrEqual(2_000);
    expect(reference.chunks).toEqual([]);
  });

  test("bounds overview retrieval and returns guided paths and freshness counts", async () => {
    const catalog = await createCatalog();
    catalog.domains[0]!.overview += `\n\n${"x".repeat(5_000)}`;
    const router = new DomainRouter(catalog, undefined, { tokenBudget: 500 });
    const result = router.getDomainOverview("customer-support");

    expect(result.truncated).toBe(true);
    expect(result.guidedPaths).toHaveLength(2);
    expect(result.domain.freshnessCounts.current).toBeGreaterThan(0);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(2_000);
  });

  test("traverses only declared related knowledge by default", async () => {
    const router = new DomainRouter(await createCatalog());
    const related = router.getRelated("customer-support", "support.concept.active-case");
    const withReferences = router.getRelated("customer-support", "support.concept.active-case", true);

    expect(related.map((item) => item.knowledgeId)).toContain(
      "support.rule.exclude-evaluation-tenants",
    );
    expect(related.some((item) => item.type === "source-reference")).toBe(false);
    expect(withReferences.map((item) => item.knowledgeId)).toContain("source:support-policy");
  });

  test("preserves stale content with a warning", async () => {
    const router = new DomainRouter(await createCatalog("2027-03-01T00:00:00Z"));
    const hit = router.searchDomain("support", "active case")[0];
    expect(hit?.freshness).toBe("stale");
    expect(hit?.warning).toContain("overdue");
  });
});

describe("append-only gap store", () => {
  test("records structured gaps without answer payloads", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "bi-knowledge-gap-"));
    cleanup.push(directory);
    const store = new JsonlGapStore(path.join(directory, "gaps.jsonl"));
    const router = new DomainRouter(await createCatalog(), store);
    await router.reportGap({
      domainId: "customer-support",
      query: "How are escalations classified?",
      reason: "no_knowledge_match",
      searchedSections: ["concepts", "rules"],
      candidateKnowledgeIds: [],
    });
    await router.reportGap({
      domainId: "customer-support",
      query: "What is the escalation clock?",
      reason: "no_knowledge_match",
      searchedSections: ["concepts"],
      candidateKnowledgeIds: [],
    });

    const gaps = await store.readAll();
    expect(gaps).toHaveLength(2);
    expect(gaps[0]?.gapId).toBeTruthy();
    expect(JSON.stringify(gaps)).not.toContain("resultSet");
  });

  test("returns the complete signal when persistence fails", async () => {
    const failingStore: GapStore = {
      async append(): Promise<void> {
        throw new Error("storage unavailable");
      },
    };
    const router = new DomainRouter(await createCatalog(), failingStore);
    const result = await router.reportGap({
      domainId: "customer-support",
      query: "How are escalations classified?",
      reason: "no_knowledge_match",
      searchedSections: ["rules"],
      candidateKnowledgeIds: [],
    });

    expect(result.persisted).toBe(false);
    expect(result.signal.query).toContain("escalations");
    expect(result.persisted ? "" : result.error).toContain("storage unavailable");
  });
});
