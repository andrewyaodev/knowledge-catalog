import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { buildCatalog } from "../src/catalog.js";
import type { CatalogBuild } from "../src/contracts.js";
import { JsonlGapStore } from "../src/gap-store.js";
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

  test("loads requested headings under the token budget and hides reference bodies", async () => {
    const catalog = await createCatalog();
    const router = new DomainRouter(catalog, undefined, { tokenBudget: 20 });
    const concept = router.getConcept("customer-support", "support.concept.active-case");
    const reference = router.getConcept("customer-support", "source:support-policy");

    expect(concept.truncated).toBe(true);
    expect(concept.chunks.length).toBeLessThan(
      catalog.domains[0]!.pages.find((page) => page.metadata.knowledge_id === "support.concept.active-case")!
        .chunks.length,
    );
    expect(reference.chunks).toEqual([]);
  });

  test("traverses only declared related knowledge by default", async () => {
    const router = new DomainRouter(await createCatalog());
    const related = router.getRelated("customer-support", "support.concept.active-case");
    const withReferences = router.getRelated("customer-support", "support.concept.active-case", true);

    expect(related.map((item) => item.knowledgeId)).toContain("support.rule.exclude-trials");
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
});
