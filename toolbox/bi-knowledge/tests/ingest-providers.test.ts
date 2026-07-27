import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  HttpIngestProvider,
  LocalIngestProvider,
  ProviderStageError,
  type ProviderPolicy,
} from "../src/ingest/providers.js";

const policy: ProviderPolicy = {
  maxSourceBytes: 250 * 1024 * 1024,
  allowedHttpHosts: ["knowledge.example.com"],
  maxRedirects: 3,
  requestTimeoutMs: 30_000,
};

async function withScratchDir<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-providers-"));
  try {
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("ingest providers", () => {
  test("stages a local PNG and hashes exact bytes", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "flow.png");
      const stageRoot = path.join(root, "stage");
      await writeFile(sourcePath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const result = await new LocalIngestProvider(policy).stage(
        { kind: "local", path: sourcePath },
        stageRoot,
      );
      expect(result.mimeType).toBe("image/png");
      expect(result.rawSha256).toHaveLength(64);
      expect(result.byteSize).toBe(8);
      expect(result.stagedPath).not.toBe(sourcePath);
      expect(result.stagedPath.startsWith(stageRoot)).toBe(true);
    });
  });

  test("rejects HTTP hosts before fetch", async () => {
    let calls = 0;
    const provider = new HttpIngestProvider(policy, async () => {
      calls += 1;
      return new Response("blocked");
    });
    await expect(
      provider.stage({ kind: "https", url: "https://evil.example/file.pdf" }, "stage"),
    ).rejects.toThrow("not allow-listed");
    expect(calls).toBe(0);
  });
});

describe("LocalIngestProvider", () => {
  test("never mutates or deletes the source file", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "note.txt");
      const original = "Line one\nLine two\n";
      await writeFile(sourcePath, original, "utf8");
      const stageRoot = path.join(root, "stage");

      await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);

      expect(await readFile(sourcePath, "utf8")).toBe(original);
    });
  });

  test("rejects sources exceeding the size limit without staging partial bytes", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "large.txt");
      await writeFile(sourcePath, "x".repeat(64));
      const stageRoot = path.join(root, "stage");
      const tightPolicy: ProviderPolicy = { ...policy, maxSourceBytes: 16 };

      await expect(
        new LocalIngestProvider(tightPolicy).stage({ kind: "local", path: sourcePath }, stageRoot),
      ).rejects.toThrow(/exceeds|maximum/i);

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("retains a fully copied file that fails signature verification", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "fake.png");
      await writeFile(sourcePath, "not actually a png");
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.message).toContain("PNG signature");
      expect(stageError.retainedInputPath).not.toBeNull();
      const retainedStat = await stat(stageError.retainedInputPath as string);
      expect(retainedStat.isFile()).toBe(true);
    });
  });

  test("rejects and retains an executable disguised with an approved extension", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "malware.txt");
      await writeFile(sourcePath, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]));
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.message).toContain("executable");
      expect(stageError.retainedInputPath).not.toBeNull();
    });
  });

  test("stages a DOCX by extension and ZIP signature", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "report.docx");
      await writeFile(
        sourcePath,
        Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(16, 0x00)]),
      );
      const stageRoot = path.join(root, "stage");

      const result = await new LocalIngestProvider(policy).stage(
        { kind: "local", path: sourcePath },
        stageRoot,
      );

      expect(result.mimeType).toBe(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
    });
  });

  test("rejects and retains an encrypted legacy Office document", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "secret.xlsx");
      await writeFile(
        sourcePath,
        Buffer.concat([
          Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
          Buffer.alloc(16, 0x00),
        ]),
      );
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.message).toContain("encrypted");
      expect(stageError.retainedInputPath).not.toBeNull();
    });
  });

  test("stages an HTML document detected by doctype", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "page.html");
      await writeFile(sourcePath, "<!DOCTYPE html>\n<html><body>Hi</body></html>\n");
      const stageRoot = path.join(root, "stage");

      const result = await new LocalIngestProvider(policy).stage(
        { kind: "local", path: sourcePath },
        stageRoot,
      );

      expect(result.mimeType).toBe("text/html");
    });
  });

  test("rejects and retains a CSV containing invalid UTF-8 bytes", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "broken.csv");
      await writeFile(sourcePath, Buffer.from([0x61, 0xff, 0xfe, 0x62]));
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.message).toContain("UTF-8");
      expect(stageError.retainedInputPath).not.toBeNull();
    });
  });

  test("rejects and retains a file with an unsupported extension", async () => {
    await withScratchDir(async (root) => {
      const sourcePath = path.join(root, "archive.zip");
      await writeFile(sourcePath, Buffer.from([0x50, 0x4b, 0x03, 0x04]));
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new LocalIngestProvider(policy).stage({ kind: "local", path: sourcePath }, stageRoot);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ProviderStageError);
      const stageError = caught as ProviderStageError;
      expect(stageError.message).toContain("Unsupported source extension");
      expect(stageError.retainedInputPath).not.toBeNull();
    });
  });

  test("rejects a locator that is not a local source", async () => {
    await withScratchDir(async (root) => {
      const stageRoot = path.join(root, "stage");
      await expect(
        new LocalIngestProvider(policy).stage(
          { kind: "https", url: "https://knowledge.example.com/a.pdf" } as never,
          stageRoot,
        ),
      ).rejects.toThrow();
    });
  });
});

describe("HttpIngestProvider", () => {
  test("follows an allow-listed redirect and records canonical locator and validators", async () => {
    await withScratchDir(async (root) => {
      const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 0x20)]);
      let calls = 0;
      const fetchImpl = async (input: string | URL | Request): Promise<Response> => {
        calls += 1;
        const url = input.toString();
        if (calls === 1) {
          expect(url).toBe("https://knowledge.example.com/old/report.pdf");
          return new Response(null, {
            status: 302,
            headers: { location: "https://knowledge.example.com/new/report.pdf" },
          });
        }
        expect(url).toBe("https://knowledge.example.com/new/report.pdf");
        return new Response(pdfBytes, {
          status: 200,
          headers: {
            "content-length": String(pdfBytes.length),
            "content-type": "application/pdf",
            etag: '"abc123"',
            "last-modified": "Wed, 21 Oct 2020 07:28:00 GMT",
          },
        });
      };

      const stageRoot = path.join(root, "stage");
      const result = await new HttpIngestProvider(policy, fetchImpl).stage(
        { kind: "https", url: "https://knowledge.example.com/old/report.pdf" },
        stageRoot,
      );

      expect(result.originalLocator).toBe("https://knowledge.example.com/old/report.pdf");
      expect(result.canonicalLocator).toBe("https://knowledge.example.com/new/report.pdf");
      expect(result.mimeType).toBe("application/pdf");
      expect(result.etag).toBe('"abc123"');
      expect(result.lastModified).toBe("Wed, 21 Oct 2020 07:28:00 GMT");
      expect(result.rawSha256).toHaveLength(64);
      expect(result.byteSize).toBe(pdfBytes.length);
      expect(calls).toBe(2);
    });
  });

  test("rejects a redirect to a host that is not allow-listed, without following it", async () => {
    await withScratchDir(async (root) => {
      let calls = 0;
      const fetchImpl = async (): Promise<Response> => {
        calls += 1;
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/file.pdf" },
        });
      };
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(policy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/a.pdf" },
          stageRoot,
        ),
      ).rejects.toThrow("not allow-listed");
      expect(calls).toBe(1);
    });
  });

  test("rejects a redirect to a non-HTTPS URL, without following it", async () => {
    await withScratchDir(async (root) => {
      let calls = 0;
      const fetchImpl = async (): Promise<Response> => {
        calls += 1;
        return new Response(null, {
          status: 302,
          headers: { location: "http://knowledge.example.com/plain.pdf" },
        });
      };
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(policy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/a.pdf" },
          stageRoot,
        ),
      ).rejects.toThrow("not allow-listed");
      expect(calls).toBe(1);
    });
  });

  test("enforces the maximum redirect count", async () => {
    await withScratchDir(async (root) => {
      const loopPolicy: ProviderPolicy = { ...policy, maxRedirects: 1 };
      let calls = 0;
      const fetchImpl = async (): Promise<Response> => {
        calls += 1;
        return new Response(null, {
          status: 302,
          headers: { location: "https://knowledge.example.com/loop" },
        });
      };
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(loopPolicy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/start" },
          stageRoot,
        ),
      ).rejects.toThrow(/redirect/i);
      expect(calls).toBe(2);
    });
  });

  test("rejects a Content-Length above the size limit before reading the body", async () => {
    await withScratchDir(async (root) => {
      const tightPolicy: ProviderPolicy = { ...policy, maxSourceBytes: 16 };
      let calls = 0;
      const fetchImpl = async (): Promise<Response> => {
        calls += 1;
        return new Response("this body would exceed the configured limit if it were ever read", {
          status: 200,
          headers: { "content-length": "999999" },
        });
      };
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(tightPolicy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/big.txt" },
          stageRoot,
        ),
      ).rejects.toThrow(/exceeds|maximum/i);
      expect(calls).toBe(1);

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("enforces the byte limit during streaming and cleans up when Content-Length is absent", async () => {
    await withScratchDir(async (root) => {
      const tightPolicy: ProviderPolicy = { ...policy, maxSourceBytes: 20 };
      const overflowStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("A".repeat(15)));
          controller.enqueue(new TextEncoder().encode("B".repeat(15)));
          controller.close();
        },
      });
      const fetchImpl = async (): Promise<Response> => new Response(overflowStream, { status: 200 });
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(tightPolicy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/overflow.txt" },
          stageRoot,
        ),
      ).rejects.toThrow(/exceeds|maximum/i);

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("retains a fully downloaded file that fails format validation", async () => {
    await withScratchDir(async (root) => {
      const cfbBytes = Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.alloc(8, 0x00),
      ]);
      const fetchImpl = async (): Promise<Response> =>
        new Response(cfbBytes, {
          status: 200,
          headers: { "content-length": String(cfbBytes.length) },
        });
      const stageRoot = path.join(root, "stage");

      let caught: unknown;
      try {
        await new HttpIngestProvider(policy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/report.docx" },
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

  test("aborts and rejects once the configured timeout elapses", async () => {
    await withScratchDir(async (root) => {
      const fastTimeoutPolicy: ProviderPolicy = { ...policy, requestTimeoutMs: 20 };
      const fetchImpl = (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("Request aborted")));
        });
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(fastTimeoutPolicy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/slow.pdf" },
          stageRoot,
        ),
      ).rejects.toThrow();
    });
  });

  test("aborts and rejects once the timeout elapses while the response body stalls, leaving no partial staged file", async () => {
    await withScratchDir(async (root) => {
      const fastTimeoutPolicy: ProviderPolicy = { ...policy, requestTimeoutMs: 20 };
      const stalledBody = new ReadableStream<Uint8Array>({
        start() {
          // Intentionally never enqueue or close: simulates a response whose
          // headers resolve immediately but whose body never delivers data.
        },
      });
      const fetchImpl = async (): Promise<Response> =>
        new Response(stalledBody, {
          status: 200,
          headers: { "content-length": "1024" },
        });
      const stageRoot = path.join(root, "stage");

      await expect(
        new HttpIngestProvider(fastTimeoutPolicy, fetchImpl).stage(
          { kind: "https", url: "https://knowledge.example.com/stalled.pdf" },
          stageRoot,
        ),
      ).rejects.toThrow();

      const entries = await readdir(stageRoot).catch(() => []);
      expect(entries.length).toBe(0);
    });
  });

  test("cancels the intermediate redirect response body before following the next hop", async () => {
    await withScratchDir(async (root) => {
      let redirectBodyCancelled = false;
      const redirectBody = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("this body must never be read"));
        },
        cancel() {
          redirectBodyCancelled = true;
        },
      });
      let calls = 0;
      const fetchImpl = async (): Promise<Response> => {
        calls += 1;
        if (calls === 1) {
          return new Response(redirectBody, {
            status: 302,
            headers: { location: "https://knowledge.example.com/final.pdf" },
          });
        }
        const pdfBytes = Buffer.from("%PDF-1.4\n");
        return new Response(pdfBytes, {
          status: 200,
          headers: { "content-length": String(pdfBytes.length) },
        });
      };
      const stageRoot = path.join(root, "stage");

      await new HttpIngestProvider(policy, fetchImpl).stage(
        { kind: "https", url: "https://knowledge.example.com/old.pdf" },
        stageRoot,
      );

      expect(redirectBodyCancelled).toBe(true);
    });
  });

  test("rejects a locator that is not an HTTPS source", async () => {
    await withScratchDir(async (root) => {
      const stageRoot = path.join(root, "stage");
      const provider = new HttpIngestProvider(policy, async () => new Response("unused"));
      await expect(
        provider.stage({ kind: "local", path: path.join(root, "a.txt") } as never, stageRoot),
      ).rejects.toThrow();
    });
  });
});
