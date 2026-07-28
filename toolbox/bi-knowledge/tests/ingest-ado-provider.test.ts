import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  AzureDevOpsIngestProvider,
  type AzureDevOpsIngestPolicy,
  type AzureDevOpsSourceLocator,
} from "../src/ingest/ado-provider.js";
import { ProviderStageError } from "../src/ingest/providers.js";

const policy: AzureDevOpsIngestPolicy = {
  maxSourceBytes: 250 * 1024 * 1024,
  allowedHttpHosts: [],
  maxRedirects: 0,
  requestTimeoutMs: 30_000,
  allowedRepositories: [
    {
      organization: "MSSCOE",
      project: "MSS COE",
      repository: "MSS COE Wiki",
      allowedPaths: ["Business-Intelligence/**"],
    },
    {
      organization: "MSSCOE",
      project: "MSS COE",
      repository: "Business Domain Knowledge",
      allowedPaths: ["sources/**"],
    },
  ],
};

const gitLocator: AzureDevOpsSourceLocator = {
  kind: "azure_devops_git",
  organization: "MSSCOE",
  project: "MSS COE",
  repository: "Business Domain Knowledge",
  path: "/sources/policy.pdf",
  ref: "refs/heads/main",
};

const wikiLocator: AzureDevOpsSourceLocator = {
  kind: "azure_devops_wiki",
  organization: "MSSCOE",
  project: "MSS COE",
  repository: "MSS COE Wiki",
  path: "/Business-Intelligence/policy.pdf",
  ref: "wikiMaster",
};

async function withScratchDir<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-ado-provider-"));
  try {
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function pdfBytes(): Buffer {
  return Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 0x20)]);
}

interface TrackedFetch {
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  calls: () => number;
  lastUrl: () => URL | undefined;
}

function trackedFetch(respond: (init?: RequestInit) => Response | Promise<Response>): TrackedFetch {
  let calls = 0;
  let lastUrl: URL | undefined;
  return {
    fetchImpl: async (input, init) => {
      calls += 1;
      lastUrl = new URL(input.toString());
      return respond(init);
    },
    calls: () => calls,
    lastUrl: () => lastUrl,
  };
}

function tokenTracker(): { tokenCalls: () => number; tokenProvider: () => Promise<string> } {
  let tokenCalls = 0;
  return {
    tokenCalls: () => tokenCalls,
    tokenProvider: async () => {
      tokenCalls += 1;
      return "token";
    },
  };
}

describe("AzureDevOpsIngestProvider allowlist enforcement", () => {
  test("blocks a repository absent from the allowlist before token acquisition or fetch", async () => {
    await withScratchDir(async (root) => {
      const { tokenCalls, tokenProvider } = tokenTracker();
      const { fetchImpl, calls } = trackedFetch(() => new Response(pdfBytes(), { status: 200 }));
      const blockedLocator: AzureDevOpsSourceLocator = {
        ...gitLocator,
        repository: "Unlisted Repo",
      };

      await expect(
        new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          blockedLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow("not allow-listed");
      expect(tokenCalls()).toBe(0);
      expect(calls()).toBe(0);
    });
  });

  test("blocks a path outside the repository's allowed prefixes before token acquisition or fetch", async () => {
    await withScratchDir(async (root) => {
      const { tokenCalls, tokenProvider } = tokenTracker();
      const { fetchImpl, calls } = trackedFetch(() => new Response(pdfBytes(), { status: 200 }));
      const blockedLocator: AzureDevOpsSourceLocator = {
        ...gitLocator,
        path: "/secrets/leak.pdf",
      };

      await expect(
        new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          blockedLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow("not allow-listed");
      expect(tokenCalls()).toBe(0);
      expect(calls()).toBe(0);
    });
  });

  test("fails closed on a traversal path before token acquisition or fetch", async () => {
    await withScratchDir(async (root) => {
      const { tokenCalls, tokenProvider } = tokenTracker();
      const { fetchImpl, calls } = trackedFetch(() => new Response(pdfBytes(), { status: 200 }));
      const traversalLocator: AzureDevOpsSourceLocator = {
        ...gitLocator,
        path: "/sources/../../secrets/leak.pdf",
      };

      await expect(
        new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          traversalLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow("Invalid relative source path");
      expect(tokenCalls()).toBe(0);
      expect(calls()).toBe(0);
    });
  });
});

describe("AzureDevOpsIngestProvider request construction", () => {
  test("issues exactly one Items API request with the expected path, ref, and query parameters", async () => {
    await withScratchDir(async (root) => {
      const bytes = pdfBytes();
      const { fetchImpl, calls, lastUrl } = trackedFetch(
        () =>
          new Response(bytes, {
            status: 200,
            headers: { "content-length": String(bytes.length) },
          }),
      );
      const { tokenProvider } = tokenTracker();

      await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
        gitLocator,
        path.join(root, "stage"),
      );

      expect(calls()).toBe(1);
      const url = lastUrl();
      expect(url).toBeDefined();
      expect(url!.pathname).toContain(
        "/_apis/git/repositories/Business%20Domain%20Knowledge/items",
      );
      expect(url!.searchParams.get("path")).toBe("/sources/policy.pdf");
      expect(url!.searchParams.get("versionDescriptor.version")).toBe("main");
      expect(url!.searchParams.get("versionDescriptor.versionType")).toBe("branch");
      expect(url!.searchParams.get("download")).toBe("true");
      expect(url!.searchParams.get("api-version")).toBe("7.1");
    });
  });

  test("retains the honestly requested ref rather than claiming a resolved commit", async () => {
    await withScratchDir(async (root) => {
      const bytes = pdfBytes();
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(bytes, {
            status: 200,
            headers: { "content-length": String(bytes.length) },
          }),
      );
      const { tokenProvider } = tokenTracker();

      const result = await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
        gitLocator,
        path.join(root, "stage"),
      );

      expect(result.refOrCommit).toBe("refs/heads/main");
    });
  });
});

describe("AzureDevOpsIngestProvider provenance", () => {
  test("never derives providerItemId or gitObjectId from response headers, even adversarial ones", async () => {
    await withScratchDir(async (root) => {
      const bytes = pdfBytes();
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(bytes, {
            status: 200,
            headers: {
              "content-length": String(bytes.length),
              "x-vss-e2eid": "00000000-0000-0000-0000-000000000000",
              etag: '"deadbeef"',
            },
          }),
      );
      const { tokenProvider } = tokenTracker();

      const result = await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
        gitLocator,
        path.join(root, "stage"),
      );

      expect(result.providerItemId).toBeNull();
      expect(result.gitObjectId).toBeNull();
      expect(result.etag).toBe('"deadbeef"');
    });
  });

  test("keeps providerItemId and gitObjectId explicitly null when no headers are present at all", async () => {
    await withScratchDir(async (root) => {
      const bytes = pdfBytes();
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(bytes, {
            status: 200,
            headers: { "content-length": String(bytes.length) },
          }),
      );
      const { tokenProvider } = tokenTracker();

      const result = await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
        wikiLocator,
        path.join(root, "stage"),
      );

      expect(result.providerItemId).toBeNull();
      expect(result.gitObjectId).toBeNull();
      expect(result.etag).toBeNull();
      expect(result.repository).toBe("MSS COE Wiki");
    });
  });
});

describe("AzureDevOpsIngestProvider canonical locator", () => {
  test("derives a stable canonical locator from normalized identity, excluding request mechanics", async () => {
    await withScratchDir(async (root) => {
      const bytes = pdfBytes();
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(bytes, {
            status: 200,
            headers: { "content-length": String(bytes.length) },
          }),
      );
      const { tokenProvider } = tokenTracker();

      const result = await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
        gitLocator,
        path.join(root, "stage"),
      );

      expect(result.canonicalLocator).toBe(
        "azure_devops_git://MSSCOE/MSS COE/Business Domain Knowledge/sources/policy.pdf@main",
      );
      expect(result.canonicalLocator).not.toContain("api-version");
      expect(result.canonicalLocator).not.toContain("download");
      expect(result.canonicalLocator).not.toContain("versionDescriptor");
      expect(result.canonicalLocator).not.toContain("https://");

      expect(result.originalLocator).toBe(
        "azure_devops_git://MSSCOE/MSS COE/Business Domain Knowledge/sources/policy.pdf@refs/heads/main",
      );
    });
  });
});

describe("AzureDevOpsIngestProvider streaming limits and integrity", () => {
  test("rejects a Content-Length above the size limit before reading the body", async () => {
    await withScratchDir(async (root) => {
      const tightPolicy: AzureDevOpsIngestPolicy = { ...policy, maxSourceBytes: 16 };
      const { fetchImpl, calls } = trackedFetch(
        () =>
          new Response("this body would exceed the configured limit if it were ever read", {
            status: 200,
            headers: { "content-length": "999999" },
          }),
      );
      const { tokenProvider } = tokenTracker();
      const stageRoot = path.join(root, "stage");

      await expect(
        new AzureDevOpsIngestProvider(tightPolicy, fetchImpl, tokenProvider).stage(
          gitLocator,
          stageRoot,
        ),
      ).rejects.toThrow(/exceeds|maximum/i);
      expect(calls()).toBe(1);

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("enforces the byte limit during streaming and cleans up when Content-Length is absent", async () => {
    await withScratchDir(async (root) => {
      const tightPolicy: AzureDevOpsIngestPolicy = { ...policy, maxSourceBytes: 20 };
      const overflowStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("A".repeat(15)));
          controller.enqueue(new TextEncoder().encode("B".repeat(15)));
          controller.close();
        },
      });
      const { fetchImpl } = trackedFetch(() => new Response(overflowStream, { status: 200 }));
      const { tokenProvider } = tokenTracker();
      const stageRoot = path.join(root, "stage");

      await expect(
        new AzureDevOpsIngestProvider(tightPolicy, fetchImpl, tokenProvider).stage(
          gitLocator,
          stageRoot,
        ),
      ).rejects.toThrow(/exceeds|maximum/i);

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("retains a fully downloaded file that fails signature verification", async () => {
    await withScratchDir(async (root) => {
      const cfbBytes = Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.alloc(8, 0x00),
      ]);
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(cfbBytes, {
            status: 200,
            headers: { "content-length": String(cfbBytes.length) },
          }),
      );
      const { tokenProvider } = tokenTracker();
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          wikiLocator,
          stageRoot,
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.retainedInputPath).not.toBeNull();
      const retainedStat = await stat(stageError.retainedInputPath as string);
      expect(retainedStat.isFile()).toBe(true);
      expect(retainedStat.size).toBe(cfbBytes.length);
    });
  });
});

describe("AzureDevOpsIngestProvider timeout handling", () => {
  test("aborts and rejects once the configured timeout elapses waiting on the request", async () => {
    await withScratchDir(async (root) => {
      const fastTimeoutPolicy: AzureDevOpsIngestPolicy = { ...policy, requestTimeoutMs: 20 };
      const { tokenProvider } = tokenTracker();
      const fetchImpl = (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("Request aborted")));
        });

      await expect(
        new AzureDevOpsIngestProvider(fastTimeoutPolicy, fetchImpl, tokenProvider).stage(
          gitLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow();
    });
  });

  test("aborts and rejects once the timeout elapses while the response body stalls, leaving no partial staged file", async () => {
    await withScratchDir(async (root) => {
      const fastTimeoutPolicy: AzureDevOpsIngestPolicy = { ...policy, requestTimeoutMs: 20 };
      const { tokenProvider } = tokenTracker();
      const stalledBody = new ReadableStream<Uint8Array>({
        start() {
          // Intentionally never enqueue or close.
        },
      });
      const { fetchImpl } = trackedFetch(
        () =>
          new Response(stalledBody, {
            status: 200,
            headers: { "content-length": "1024" },
          }),
      );
      const stageRoot = path.join(root, "stage");

      await expect(
        new AzureDevOpsIngestProvider(fastTimeoutPolicy, fetchImpl, tokenProvider).stage(
          gitLocator,
          stageRoot,
        ),
      ).rejects.toThrow();

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });
});

describe("AzureDevOpsIngestProvider failure classification", () => {
  test("classifies a 403 response as a permission failure", async () => {
    await withScratchDir(async (root) => {
      const { fetchImpl } = trackedFetch(() => new Response("forbidden", { status: 403 }));
      const { tokenProvider } = tokenTracker();

      await expect(
        new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          gitLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow("[ado_ingest:permission]");
    });
  });

  test("classifies a thrown network error as a network failure", async () => {
    await withScratchDir(async (root) => {
      const fetchImpl = async (): Promise<Response> => {
        throw new Error("fetch failed ECONNRESET");
      };
      const { tokenProvider } = tokenTracker();

      await expect(
        new AzureDevOpsIngestProvider(policy, fetchImpl, tokenProvider).stage(
          gitLocator,
          path.join(root, "stage"),
        ),
      ).rejects.toThrow("[ado_ingest:network]");
    });
  });
});
