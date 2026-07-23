import { describe, expect, test } from "bun:test";
import path from "node:path";

import type { KnowledgeSource, SourceFile } from "../src/contracts.js";
import { buildCatalog } from "../src/catalog.js";
import { loadBundle } from "../src/loader.js";
import { LocalKnowledgeSource, sha256 } from "../src/source.js";
import { validateBundle } from "../src/validator.js";

const fixtureRoot = path.resolve(import.meta.dir, "fixtures/valid");

describe("governed catalog build", () => {
  test("normalizes the valid bundle with stable chunks, aliases, and supersession", async () => {
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot, "fixture-ref"));
    const catalog = buildCatalog(bundle, new Date("2026-07-24T00:00:00Z"));
    const issues = validateBundle(bundle, catalog);
    const errors = issues.filter((issue) => issue.severity === "error");
    const pages = catalog.domains[0]?.pages ?? [];
    const oldRule = pages.find((page) => page.metadata.knowledge_id === "support.rule.exclude-trials");
    const activeCase = pages.find((page) => page.metadata.knowledge_id === "support.concept.active-case");

    expect(errors).toEqual([]);
    expect(catalog.sourceRefOrCommit).toBe("fixture-ref");
    expect(pages.every((page) => page.chunks.length > 0)).toBe(true);
    expect(activeCase?.metadata.aliases).toEqual(["concepts/open-case.md"]);
    expect(oldRule?.metadata.superseded_by).toBe("support.rule.exclude-evaluation-tenants");
  });

  test("keeps stale pages retrievable and emits warnings", async () => {
    const bundle = await loadBundle(new LocalKnowledgeSource(fixtureRoot));
    const catalog = buildCatalog(bundle, new Date("2027-03-01T00:00:00Z"));
    const issues = validateBundle(bundle, catalog);

    expect(catalog.domains[0]?.pages.length).toBeGreaterThan(0);
    expect(catalog.domains[0]?.freshness).toBe("stale");
    expect(issues.some((issue) => issue.code === "stale_review" && issue.severity === "warning")).toBe(true);
  });

  test("reports cross-page and link failures together", async () => {
    const base = new LocalKnowledgeSource(fixtureRoot);
    const memory = await MemorySource.from(base);
    memory.replace(
      "domains/customer-support/concepts/active-case.md",
      (content) =>
        content
          .replace("support.concept.active-case", "support.rule.exclude-trials")
          .replace("## Interpretation", "## Interpretation\n\n[Missing](../rules/missing.md)"),
    );
    memory.replace(
      "domains/customer-support/events/policy-change.md",
      (content) => content.replace("type: business-event", "type: business-rule"),
    );

    const bundle = await loadBundle(memory);
    const catalog = buildCatalog(bundle, new Date("2026-07-24T00:00:00Z"));
    const codes = validateBundle(bundle, catalog).map((issue) => issue.code);

    expect(codes).toContain("duplicate_knowledge_id");
    expect(codes).toContain("broken_internal_link");
    expect(codes).toContain("section_type_mismatch");
  });
});

class MemorySource implements KnowledgeSource {
  private constructor(private readonly files: Map<string, string>) {}

  public static async from(source: KnowledgeSource): Promise<MemorySource> {
    const files = new Map<string, string>();
    for (const filePath of await source.listFiles("domains")) {
      files.set(filePath, (await source.getFile(filePath)).content);
    }
    return new MemorySource(files);
  }

  public replace(filePath: string, mutate: (content: string) => string): void {
    const current = this.files.get(filePath);
    if (current === undefined) {
      throw new Error(`Missing fixture ${filePath}`);
    }
    this.files.set(filePath, mutate(current));
  }

  public async getFile(relativePath: string): Promise<SourceFile> {
    const content = this.files.get(relativePath);
    if (content === undefined) {
      throw new Error(`Missing fixture ${relativePath}`);
    }
    return {
      content,
      metadata: {
        sourceKind: "local",
        sourcePath: relativePath,
        sourceRefOrCommit: "memory",
        contentHash: sha256(content),
      },
    };
  }

  public async listFiles(relativePath: string): Promise<string[]> {
    return [...this.files.keys()].filter((file) => file.startsWith(`${relativePath}/`)).sort();
  }
}
