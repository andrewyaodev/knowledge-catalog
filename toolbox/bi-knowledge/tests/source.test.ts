import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { KnowledgeSource, SourceFile } from "../src/contracts.js";
import {
  AzureDevOpsKnowledgeSource,
  classifyAzureDevOpsFailure,
} from "../src/ado-source.js";
import {
  CachingKnowledgeSource,
  LocalKnowledgeSource,
  normalizeRelativePath,
  sha256,
} from "../src/source.js";

const fixtureRoot = path.resolve(import.meta.dir, "fixtures/valid");

describe("source path policy", () => {
  test("normalizes separators and rejects traversal", () => {
    expect(normalizeRelativePath("domains\\customer-support\\domain.yaml")).toBe(
      "domains/customer-support/domain.yaml",
    );
    expect(() => normalizeRelativePath("../secret.txt")).toThrow("Invalid relative source path");
    expect(() => normalizeRelativePath("domains/../secret.txt")).toThrow(
      "Invalid relative source path",
    );
  });
});

describe("local source", () => {
  test("returns deterministic provenance", async () => {
    const source = new LocalKnowledgeSource(fixtureRoot, "fixture-ref");
    const file = await source.getFile("domains/customer-support/domain.yaml");
    expect(file.metadata.sourceKind).toBe("local");
    expect(file.metadata.sourceRefOrCommit).toBe("fixture-ref");
    expect(file.metadata.contentHash).toBe(sha256(file.content));
    expect(await source.listFiles("domains/customer-support")).toContain(
      "domains/customer-support/concepts/active-case.md",
    );
  });

  test("listFiles orders entries by deterministic code-unit comparison, not locale-dependent collation (rf1)", async () => {
    // `localeCompare` without an explicit locale is inherently
    // environment-dependent: its result can vary across machines, Node
    // builds, and available ICU data. These five names are specifically
    // chosen so that typical locale-aware collation (case-insensitive-ish,
    // punctuation-lenient) and strict UTF-16 code-unit order disagree --
    // proving `listFiles` uses the latter, deterministic ordering.
    const root = await mkdtemp(path.join(os.tmpdir(), "source-order-"));
    try {
      const names = ["_Zeta.md", "alpha.md", "Beta.md", "10-numeric.md", "2-numeric.md"];
      await mkdir(path.join(root, "entries"), { recursive: true });
      for (const name of names) {
        await writeFile(path.join(root, "entries", name), "content", "utf8");
      }

      const source = new LocalKnowledgeSource(root);
      const listed = await source.listFiles("entries");

      // Strict UTF-16 code-unit order: digits (0x30-0x39) < uppercase
      // (0x41-0x5A) < underscore (0x5F) < lowercase (0x61-0x7A).
      expect(listed).toEqual([
        "entries/10-numeric.md",
        "entries/2-numeric.md",
        "entries/Beta.md",
        "entries/_Zeta.md",
        "entries/alpha.md",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("listFiles orders subdirectories the same deterministic way as files", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "source-order-dirs-"));
    try {
      await mkdir(path.join(root, "entries", "_Zeta"), { recursive: true });
      await mkdir(path.join(root, "entries", "alpha"), { recursive: true });
      await mkdir(path.join(root, "entries", "Beta"), { recursive: true });
      await writeFile(path.join(root, "entries", "_Zeta", "file.md"), "z", "utf8");
      await writeFile(path.join(root, "entries", "alpha", "file.md"), "a", "utf8");
      await writeFile(path.join(root, "entries", "Beta", "file.md"), "b", "utf8");

      const source = new LocalKnowledgeSource(root);
      const listed = await source.listFiles("entries");

      expect(listed).toEqual([
        "entries/Beta/file.md",
        "entries/_Zeta/file.md",
        "entries/alpha/file.md",
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("source cache", () => {
  test("coalesces successful reads and does not retain failures", async () => {
    let calls = 0;
    const inner: KnowledgeSource = {
      async getFile(): Promise<SourceFile> {
        calls += 1;
        if (calls === 1) {
          throw new Error("temporary failure");
        }
        return {
          content: "ok",
          metadata: {
            sourceKind: "local",
            sourcePath: "domains/a.md",
            sourceRefOrCommit: "ref",
            contentHash: sha256("ok"),
          },
        };
      },
      async listFiles(): Promise<string[]> {
        return [];
      },
    };
    const cache = new CachingKnowledgeSource(inner, 60_000);

    await expect(cache.getFile("domains/a.md")).rejects.toThrow("temporary failure");
    expect((await cache.getFile("domains/a.md")).content).toBe("ok");
    expect((await cache.getFile("domains/a.md")).content).toBe("ok");
    expect(calls).toBe(2);
  });
});

describe("Azure DevOps source", () => {
  const config = {
    organization: "MSSCOE",
    project: "MSS COE",
    repository: "Business Domain Knowledge",
    ref: "refs/heads/main",
    allowedPaths: ["domains/**"],
  } as const;

  test("enforces the allowlist before authentication", async () => {
    let tokenCalls = 0;
    const source = new AzureDevOpsKnowledgeSource(config, fetch, async () => {
      tokenCalls += 1;
      return "token";
    });
    await expect(source.getFile("secrets/file.md")).rejects.toThrow("not allow-listed");
    expect(tokenCalls).toBe(0);
  });

  test("uses the Items API and records repository provenance", async () => {
    let requestedUrl = "";
    const fetcher = async (input: string | URL | Request): Promise<Response> => {
      requestedUrl = input.toString();
      return new Response("content", { status: 200, headers: { "content-type": "text/plain" } });
    };
    const source = new AzureDevOpsKnowledgeSource(config, fetcher, async () => "token");
    const file = await source.getFile("domains/customer-support/index.md");

    expect(requestedUrl).toContain("_apis/git/repositories/Business%20Domain%20Knowledge/items");
    expect(requestedUrl).toContain("versionDescriptor.version=main");
    expect(file.metadata.repository).toBe("Business Domain Knowledge");
    expect(file.metadata.contentHash).toBe(sha256("content"));
  });

  test("normalizes leading-slash paths returned by the Items API", async () => {
    const source = new AzureDevOpsKnowledgeSource(
      config,
      async () =>
        Response.json({
          value: [
            {
              path: "/domains/customer-support/domain.yaml",
              gitObjectType: "blob",
            },
          ],
        }),
      async () => "token",
    );

    expect(await source.listFiles("domains")).toEqual([
      "domains/customer-support/domain.yaml",
    ]);
  });

  test("classifies failures without returning a fallback", async () => {
    const source = new AzureDevOpsKnowledgeSource(
      config,
      async () => new Response("Forbidden", { status: 403 }),
      async () => "token",
    );
    await expect(source.getFile("domains/customer-support/index.md")).rejects.toThrow(
      "[ado_source:permission]",
    );
    expect(classifyAzureDevOpsFailure(new Error("fetch failed ECONNRESET"))).toBe("network");
  });
});
