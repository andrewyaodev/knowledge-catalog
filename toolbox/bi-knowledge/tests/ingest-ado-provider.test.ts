import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { AzureDevOpsIngestProvider } from "../src/ingest/ado-provider.js";

describe("ADO ingest provider", () => {
  test("downloads raw blob bytes and records repository lineage", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-ado-"));
    try {
      let requested = "";
      const provider = new AzureDevOpsIngestProvider(
        {
          maxSourceBytes: 250 * 1024 * 1024,
          allowedHttpHosts: [],
          maxRedirects: 3,
          requestTimeoutMs: 30_000,
        },
        async (input) => {
          requested = input.toString();
          return new Response("%PDF-policy", {
            status: 200,
            headers: {
              "content-type": "application/pdf",
              "x-vss-e2eid": "provider-item",
            },
          });
        },
        async () => "token",
      );

      const staged = await provider.stage(
        {
          kind: "azure_devops_wiki",
          organization: "MSSCOE",
          project: "MSS COE",
          repository: "MSS COE Wiki",
          path: "/Business-Intelligence/policy.pdf",
          ref: "wikiMaster",
        },
        root,
      );

      expect(requested).toContain("download=true");
      expect(staged.repository).toBe("MSS COE Wiki");
      expect(staged.refOrCommit).toBe("wikiMaster");
      expect(staged.rawSha256).toHaveLength(64);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("rejects ADO errors without fallback content", async () => {
    const provider = new AzureDevOpsIngestProvider(
      {
        maxSourceBytes: 250 * 1024 * 1024,
        allowedHttpHosts: [],
        maxRedirects: 3,
        requestTimeoutMs: 30_000,
      },
      async () => new Response("Forbidden", { status: 403 }),
      async () => "token",
    );
    await expect(
      provider.stage(
        {
          kind: "azure_devops_git",
          organization: "MSSCOE",
          project: "MSS COE",
          repository: "Business Domain Knowledge",
          path: "/sources/policy.pdf",
          ref: "main",
        },
        "stage",
      ),
    ).rejects.toThrow("[ado_ingest:permission]");
  });
});
