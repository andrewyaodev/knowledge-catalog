import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { buildCatalog } from "../src/catalog.js";
import { loadBundle } from "../src/loader.js";
import { writeProjections } from "../src/projections.js";
import { LocalKnowledgeSource } from "../src/source.js";
import { validateBundle } from "../src/validator.js";

const fixtureRoot = path.resolve(import.meta.dir, "fixtures/valid");
const cleanup: string[] = [];

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("generated projections", () => {
  test("writes deterministic catalog, Wiki navigation, and freshness artifacts", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "bi-knowledge-"));
    cleanup.push(parent);
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot, "fixture-ref"));
    const catalog = buildCatalog(bundle, new Date("2027-03-01T00:00:00Z"));
    const issues = validateBundle(bundle, catalog);
    const first = await writeProjections(catalog, issues, path.join(parent, "first"));
    const second = await writeProjections(catalog, issues, path.join(parent, "second"));

    expect(await readFile(first.catalogPath, "utf8")).toBe(await readFile(second.catalogPath, "utf8"));
    expect(
      await readFile(path.join(first.domainsRoot, "customer-support", "domain.yaml"), "utf8"),
    ).toBe(
      await readFile(path.join(second.domainsRoot, "customer-support", "domain.yaml"), "utf8"),
    );
    const compiledConcept = await readFile(
      path.join(first.domainsRoot, "customer-support", "concepts", "active-case.md"),
      "utf8",
    );
    expect(compiledConcept).toContain("type: business-concept");
    expect(compiledConcept).toContain("# Active case");
    expect(
      await readFile(path.join(first.domainsRoot, "customer-support", "index.md"), "utf8"),
    ).toContain("# Business Overview");
    const compiledBundle = await loadBundle(
      new LocalKnowledgeSource(first.outputRoot, "compiled-ref"),
    );
    const compiledCatalog = buildCatalog(compiledBundle, new Date("2027-03-01T00:00:00Z"));
    expect(
      validateBundle(compiledBundle, compiledCatalog).filter(
        (issue) => issue.severity === "error",
      ),
    ).toEqual([]);
    expect(await readFile(path.join(first.wikiRoot, ".order"), "utf8")).toBe("Business-Domains\n");

    const concept = await readFile(
      path.join(
        first.wikiRoot,
        "Business-Domains",
        "customer-support",
        "Key-Concepts",
        "active-case.md",
      ),
      "utf8",
    );
    expect(concept.startsWith("---")).toBe(false);
    expect(concept).toContain("Freshness: **stale**");
    expect(concept).toContain("**Path:** Business Domains / Customer Support / Key Concepts");
    const overview = await readFile(
      path.join(first.wikiRoot, "Business-Domains", "customer-support", "Overview.md"),
      "utf8",
    );
    expect(overview).toContain("(Key-Concepts/active-case.md)");
    expect(overview).not.toContain("(concepts/active-case.md)");

    const references = await readFile(
      path.join(first.wikiRoot, "Business-Domains", "customer-support", "References.md"),
      "utf8",
    );
    expect(references).toContain("https://example.com/policies/customer-support");
    expect(references).not.toContain("Production reporting excludes");

    const freshness = JSON.parse(await readFile(first.freshnessReportPath, "utf8")) as {
      domains: Array<{ domainId: string; duePages: unknown[] }>;
    };
    expect(freshness.domains[0]?.domainId).toBe("customer-support");
    expect(freshness.domains[0]?.duePages.length).toBeGreaterThan(0);
  });

  test("does not produce success-shaped output when validation fails", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "bi-knowledge-"));
    cleanup.push(parent);
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot));
    const catalog = buildCatalog(bundle, new Date("2026-07-24T00:00:00Z"));

    await expect(
      writeProjections(
        catalog,
        [{ severity: "error", code: "seeded", message: "Seeded validation error" }],
        path.join(parent, "blocked"),
      ),
    ).rejects.toThrow("Projection blocked");
  });

  test("rejects Wiki output path collisions", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "bi-knowledge-"));
    cleanup.push(parent);
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot));
    const catalog = buildCatalog(bundle, new Date("2026-07-24T00:00:00Z"));
    const original = catalog.domains[0]!.pages.find(
      (page) => page.metadata.knowledge_id === "support.concept.active-case",
    )!;
    catalog.domains[0]!.pages.push({
      ...original,
      path: "domains/customer-support/concepts/duplicate/active-case.md",
      metadata: { ...original.metadata, knowledge_id: "support.concept.duplicate-active-case" },
    });

    await expect(writeProjections(catalog, [], path.join(parent, "collision"))).rejects.toThrow(
      "projection path collision",
    );
  });

  test("rejects case-insensitive compiled domain path collisions", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "bi-knowledge-"));
    cleanup.push(parent);
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot));
    const catalog = buildCatalog(bundle, new Date("2026-07-24T00:00:00Z"));
    const original = catalog.domains[0]!.pages.find(
      (page) => page.metadata.knowledge_id === "support.concept.active-case",
    )!;
    catalog.domains[0]!.pages.push({
      ...original,
      path: "domains/customer-support/concepts/ACTIVE-CASE.md",
      metadata: { ...original.metadata, knowledge_id: "support.concept.active-case-uppercase" },
    });

    await expect(writeProjections(catalog, [], path.join(parent, "collision"))).rejects.toThrow(
      "Compiled domain path collision",
    );
  });
});
