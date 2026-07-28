# Copilot-Native Multi-Format Ingest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Copilot-guided preprocessing workflow that turns reviewed batches of mixed-format sources into traceable Markdown evidence and human-approved governed knowledge proposals.

**Architecture:** Add a separate `src/ingest/` subsystem beside the existing governed compiler. The subsystem stages source bytes, fingerprints them, checks an append-only registry, hands new sources to Copilot through a file contract, validates returned Markdown, finds duplicate or revision candidates, and writes promotion proposals under `ingest/`; it never bypasses the existing `domains/` validator or PR review.

**Tech Stack:** Node.js 22, TypeScript 6 in strict ESM mode, Bun tests, Zod, YAML, Node streams and crypto, existing Azure CLI authentication, existing `cac` CLI.

## Global Constraints

- Preserve the existing governed compiler, Wiki generator, retrieval catalog, MCP router, and six-tool MCP contract.
- Accept at most 20 source files, 2 GB total, and 250 MB per source in one ingest batch.
- Support local files, HTTP(S), Azure DevOps Git, and Azure DevOps Wiki providers.
- Support PDF, DOCX, PPTX, XLSX, CSV, HTML, TXT, Markdown, PNG, and JPEG; unsupported or encrypted inputs become explicit `needs-review` or `failed` records.
- Copilot performs conversion and semantic interpretation. Do not add model weights, a model runtime, or a separate cloud OCR, vision, embedding, or document-intelligence API.
- Persist full extracted Markdown, summary, source metadata, source-byte SHA-256, Markdown SHA-256, normalized-text SHA-256, duplicate fingerprint, warnings, and uncertainties.
- Never delete an upstream provider source. Delete only owned staged binaries after durable snapshot verification; retain failed staged inputs until explicit cleanup.
- Treat provider drift as a prominent promotion warning, not a technical blocker.
- Never auto-merge near-duplicate sources and never publish preprocessing output directly to `main`.
- Keep `ingest/` outside `domains/`; only the existing governed compiler validates and publishes approved domain knowledge.
- Keep every source in an explicit lifecycle state and make reruns idempotent.
- Validate with a reproducible 1,000-file, 2-GB, 200-image soak and a 100-file live Copilot evaluation supplied by the user.
- Use ASCII in source code and follow the existing repository's focused-file, strict-type, and fail-closed patterns.

---

## File map

Create these focused units:

```text
toolbox/bi-knowledge/src/ingest/
  contracts.ts             Zod schemas and public ingest types
  fingerprints.ts          Streaming hashes, text normalization, and SimHash
  registry.ts              Append-only JSONL registry and read indexes
  signatures.ts            Extension/MIME/signature compatibility checks
  providers.ts             Provider interface and local/HTTP acquisition
  ado-provider.ts          ADO Git/Wiki acquisition through Items API
  batch.ts                 Batch preparation, lifecycle, staging, and cleanup
  conversion.ts            Copilot file-handoff and conversion validation
  duplicates.ts            Exact, revision, normalized, and near-match analysis
  promotion.ts             Review package and proposed governed-page output
  reports.ts               Batch, soak, and quality report builders
  soak.ts                  Reproducible pressure-corpus runner
  evaluation.ts            Live Copilot rubric and scoring

toolbox/bi-knowledge/templates/
  copilot-ingest-instructions.md
  ingest-batch.example.yaml

toolbox/bi-knowledge/tests/
  ingest-contracts.test.ts
  ingest-fingerprints.test.ts
  ingest-registry.test.ts
  ingest-providers.test.ts
  ingest-batch.test.ts
  ingest-conversion.test.ts
  ingest-duplicates.test.ts
  ingest-promotion.test.ts
  ingest-soak.test.ts
  ingest-evaluation.test.ts
```

Modify:

```text
toolbox/bi-knowledge/src/cli.ts
toolbox/bi-knowledge/src/index.ts
toolbox/bi-knowledge/package.json
toolbox/bi-knowledge/README.md
toolbox/bi-knowledge/azure-pipelines.yml
.gitignore
```

---

### Task 1: Define strict ingest contracts

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/contracts.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-contracts.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: Zod and the repository's strict-schema convention.
- Produces: `ingestBatchSchema`, `sourceEnvelopeSchema`, `conversionSubmissionSchema`, `registryEventSchema`, `IngestBatch`, `SourceEnvelope`, `ConversionSubmission`, `RegistryEvent`, and all ingest enums.

- [ ] **Step 1: Write contract tests that enforce batch limits, explicit nulls, and lifecycle values**

```ts
import { describe, expect, test } from "bun:test";

import {
  ingestBatchSchema,
  sourceEnvelopeSchema,
  type SourceEnvelope,
} from "../src/ingest/contracts.js";

const source = (index: number) => ({
  locator: { kind: "local" as const, path: `C:\\wiki\\source-${index}.pdf` },
});

describe("ingest contracts", () => {
  test("accepts at most 20 sources and 2 GB", () => {
    expect(
      ingestBatchSchema.parse({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: Array.from({ length: 20 }, (_, index) => source(index)),
      }).sources,
    ).toHaveLength(20);

    expect(() =>
      ingestBatchSchema.parse({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: Array.from({ length: 21 }, (_, index) => source(index)),
      }),
    ).toThrow();
  });

  test("requires unavailable metadata to be explicit null", () => {
    const value: SourceEnvelope = sourceEnvelopeSchema.parse({
      schema_version: "1.0",
      source_id: "source:11111111-1111-4111-8111-111111111111",
      source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
      ingest_id: "ingest:33333333-3333-4333-8333-333333333333",
      status: "converted",
      provider: {
        kind: "local",
        original_locator: "C:\\wiki\\policy.pdf",
        canonical_locator: "C:\\wiki\\policy.pdf",
        provider_item_id: null,
        repository: null,
        ref_or_commit: null,
        git_object_id: null,
        etag: null,
        last_modified: null,
      },
      source: {
        title: "Policy",
        mime_type: "application/pdf",
        extension: ".pdf",
        byte_size: 1024,
        source_date: null,
        retrieved_at: "2026-07-27T10:00:00.000Z",
        raw_sha256: "a".repeat(64),
      },
      conversion: {
        copilot_product: "github-copilot",
        session_id: null,
        converted_at: "2026-07-27T10:01:00.000Z",
        markdown_sha256: "b".repeat(64),
        normalized_text_sha256: "c".repeat(64),
        near_duplicate_fingerprint: "simhash64:v1:0123456789abcdef",
        summary: "This policy defines the support case lifecycle.",
        warnings: [],
        uncertainties: [],
        staged_binary_deleted_at: null,
      },
      promotion: {
        candidate_domain_ids: ["customer-support"],
        candidate_knowledge_ids: [],
        promoted_knowledge_ids: [],
      },
    });

    expect(value.provider.etag).toBeNull();
    expect(value.status).toBe("converted");
  });
});
```

- [ ] **Step 2: Run the contract test and confirm the missing module failure**

Run:

```powershell
Set-Location toolbox\bi-knowledge
bun test tests\ingest-contracts.test.ts
```

Expected: FAIL with `Cannot find module '../src/ingest/contracts.js'`.

- [ ] **Step 3: Implement strict versioned schemas and inferred types**

Create `src/ingest/contracts.ts` with these exact public values and limits:

```ts
import { z } from "zod";

export const MAX_BATCH_FILES = 20;
export const MAX_BATCH_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_SOURCE_BYTES = 250 * 1024 * 1024;

export const sourceStatuses = [
  "discovered",
  "fingerprinted",
  "already-ingested",
  "converting",
  "converted",
  "needs-review",
  "failed",
  "promotion-proposed",
  "promoted",
  "deferred",
  "discarded",
] as const;

const uuidId = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`));
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const nullableText = z.string().min(1).nullable();

export const sourceLocatorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("local"), path: z.string().min(1) }),
  z.strictObject({ kind: z.literal("https"), url: z.url().refine((value) => value.startsWith("https://")) }),
  z.strictObject({
    kind: z.enum(["azure_devops_git", "azure_devops_wiki"]),
    organization: z.string().min(1),
    project: z.string().min(1),
    repository: z.string().min(1),
    path: z.string().min(1),
    ref: z.string().min(1),
  }),
]);

export const ingestBatchSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  ingest_id: uuidId("ingest"),
  created_at: z.iso.datetime(),
  sources: z.array(z.strictObject({ locator: sourceLocatorSchema })).min(1).max(MAX_BATCH_FILES),
});

export const sourceEnvelopeSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  ingest_id: uuidId("ingest"),
  status: z.enum(sourceStatuses),
  provider: z.strictObject({
    kind: z.enum(["local", "https", "azure_devops_git", "azure_devops_wiki"]),
    original_locator: z.string().min(1),
    canonical_locator: z.string().min(1),
    provider_item_id: nullableText,
    repository: nullableText,
    ref_or_commit: nullableText,
    git_object_id: nullableText,
    etag: nullableText,
    last_modified: nullableText,
  }),
  source: z.strictObject({
    title: z.string().min(1).max(500),
    mime_type: z.string().min(1).max(200),
    extension: z.string().regex(/^\.[a-z0-9]+$/),
    byte_size: z.number().int().min(0).max(MAX_SOURCE_BYTES),
    source_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    retrieved_at: z.iso.datetime(),
    raw_sha256: sha256,
  }),
  conversion: z.strictObject({
    copilot_product: z.enum(["github-copilot", "microsoft-365-copilot"]),
    session_id: nullableText,
    converted_at: z.iso.datetime(),
    markdown_sha256: sha256,
    normalized_text_sha256: sha256,
    near_duplicate_fingerprint: z.string().regex(/^simhash64:v1:[a-f0-9]{16}$/),
    summary: z.string().min(20).max(1000),
    warnings: z.array(z.string().min(1).max(1000)).max(100),
    uncertainties: z.array(z.string().min(1).max(1000)).max(100),
    staged_binary_deleted_at: z.iso.datetime().nullable(),
  }),
  promotion: z.strictObject({
    candidate_domain_ids: z.array(z.string().min(1)).max(20),
    candidate_knowledge_ids: z.array(z.string().min(1)).max(100),
    promoted_knowledge_ids: z.array(z.string().min(1)).max(100),
  }),
});

export const conversionSubmissionSchema = z.strictObject({
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  copilot_product: z.enum(["github-copilot", "microsoft-365-copilot"]),
  session_id: nullableText,
  markdown_path: z.string().min(1),
  summary: z.string().min(20).max(1000),
  warnings: z.array(z.string()).max(100),
  uncertainties: z.array(z.string()).max(100),
  image_analysis: z
    .strictObject({
      visible_text: z.array(z.string()),
      nodes: z.array(z.string()),
      connections: z.array(z.strictObject({ from: z.string(), to: z.string(), label: z.string().nullable() })),
      groups: z.array(z.strictObject({ name: z.string(), members: z.array(z.string()) })),
    })
    .nullable(),
});

export const registryEventSchema = z.strictObject({
  schema_version: z.literal("1.0"),
  event_id: uuidId("event"),
  recorded_at: z.iso.datetime(),
  source_id: uuidId("source"),
  source_version_id: uuidId("source-version"),
  ingest_id: uuidId("ingest"),
  from_status: z.enum(sourceStatuses).nullable(),
  to_status: z.enum(sourceStatuses),
  detail: z.record(z.string(), z.unknown()),
});

export type SourceLocator = z.infer<typeof sourceLocatorSchema>;
export type IngestBatch = z.infer<typeof ingestBatchSchema>;
export type SourceEnvelope = z.infer<typeof sourceEnvelopeSchema>;
export type ConversionSubmission = z.infer<typeof conversionSubmissionSchema>;
export type RegistryEvent = z.infer<typeof registryEventSchema>;
export type SourceStatus = (typeof sourceStatuses)[number];
```

Export the module from `src/index.ts`:

```ts
export * from "./ingest/contracts.js";
```

- [ ] **Step 4: Run the focused test and compile**

Run:

```powershell
bun test tests\ingest-contracts.test.ts
npm run compile
```

Expected: both commands pass.

- [ ] **Step 5: Commit the contracts**

```powershell
git add toolbox/bi-knowledge/src/ingest/contracts.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-contracts.test.ts
git commit -m "feat(ingest): define source contracts" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 2: Add deterministic fingerprints and append-only registry

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/fingerprints.ts`
- Create: `toolbox/bi-knowledge/src/ingest/registry.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-fingerprints.test.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-registry.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: `RegistryEvent`, `SourceEnvelope`, and SHA-256 strings from Task 1.
- Produces: `hashFile(filePath)`, `hashText(text)`, `normalizeExtractedText(text)`, `simHash64(text)`, `simHashDistance(left, right)`, and `JsonlIngestRegistry`.

- [ ] **Step 1: Write failing fingerprint tests**

```ts
import { describe, expect, test } from "bun:test";

import {
  hashText,
  normalizeExtractedText,
  simHash64,
  simHashDistance,
} from "../src/ingest/fingerprints.js";

describe("ingest fingerprints", () => {
  test("normalizes harmless Markdown differences", () => {
    const left = "# Policy\n\nCases   close after resolution.";
    const right = "Policy\r\n\r\nCases close after resolution.";
    expect(normalizeExtractedText(left)).toBe(normalizeExtractedText(right));
    expect(hashText(normalizeExtractedText(left))).toBe(hashText(normalizeExtractedText(right)));
  });

  test("shortlists related text without claiming equality", () => {
    const left = simHash64("A case moves from intake to triage, handling, and resolution.");
    const right = simHash64("Support cases move from intake through triage and handling to resolution.");
    const unrelated = simHash64("Invoices are recognized at the end of each fiscal month.");
    expect(simHashDistance(left, right)).toBeLessThan(simHashDistance(left, unrelated));
    expect(left).toMatch(/^simhash64:v1:[a-f0-9]{16}$/);
  });
});
```

- [ ] **Step 2: Write failing registry persistence and idempotency tests**

```ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { JsonlIngestRegistry } from "../src/ingest/registry.js";

describe("JSONL ingest registry", () => {
  test("persists events and finds exact source hashes after reopen", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-registry-"));
    try {
      const registryPath = path.join(root, "sources.jsonl");
      const first = await JsonlIngestRegistry.open(registryPath);
      await first.append({
        schema_version: "1.0",
        event_id: "event:11111111-1111-4111-8111-111111111111",
        recorded_at: "2026-07-27T10:00:00.000Z",
        source_id: "source:22222222-2222-4222-8222-222222222222",
        source_version_id: "source-version:33333333-3333-4333-8333-333333333333",
        ingest_id: "ingest:44444444-4444-4444-8444-444444444444",
        from_status: null,
        to_status: "fingerprinted",
        detail: {
          canonical_locator: "C:\\wiki\\policy.pdf",
          raw_sha256: "a".repeat(64),
        },
      });

      const reopened = await JsonlIngestRegistry.open(registryPath);
      expect(reopened.findExact("C:\\wiki\\policy.pdf", "a".repeat(64))?.source_id).toBe(
        "source:22222222-2222-4222-8222-222222222222",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 3: Run both tests and confirm missing-module failures**

Run:

```powershell
bun test tests\ingest-fingerprints.test.ts tests\ingest-registry.test.ts
```

Expected: FAIL because `fingerprints.js` and `registry.js` do not exist.

- [ ] **Step 4: Implement streaming SHA-256, normalized text, and 64-bit SimHash**

Implement `fingerprints.ts` with Node `createHash`, `createReadStream`, `readline`,
and `bigint`. Normalize Unicode with `NFKC`, remove Markdown heading/list markers,
lowercase, and collapse whitespace. Tokenize into lowercase alphanumeric words.
For each token, hash with SHA-256, use the first 64 bits, add or subtract one in
64 vector positions, and emit the sign bits as exactly 16 lowercase hexadecimal
characters. Parse and compare fingerprints with XOR and bit counting.

Use these exact signatures:

```ts
export async function hashFile(filePath: string): Promise<string>;
export function hashText(text: string): string;
export function normalizeExtractedText(text: string): string;
export function simHash64(text: string): string;
export function simHashDistance(left: string, right: string): number;
```

Reject malformed SimHash values instead of coercing them.

- [ ] **Step 5: Implement the append-only registry with fsync-before-success**

`JsonlIngestRegistry.open(filePath)` must create the parent folder, read every
non-empty JSONL row through `registryEventSchema`, and build indexes by
`source_id`, `source_version_id`, `canonical_locator`, and `raw_sha256`.

`append(event)` must:

1. validate before opening the file;
2. open with append mode;
3. write one JSON line;
4. call `sync()`;
5. close the handle;
6. update in-memory indexes only after durable write succeeds.

Expose:

```ts
export class JsonlIngestRegistry {
  static open(filePath: string): Promise<JsonlIngestRegistry>;
  append(event: RegistryEvent): Promise<void>;
  findExact(canonicalLocator: string, rawSha256: string): RegistryEvent | undefined;
  eventsForSource(sourceId: string): readonly RegistryEvent[];
  allEvents(): readonly RegistryEvent[];
}
```

- [ ] **Step 6: Run focused tests and compile**

Run:

```powershell
bun test tests\ingest-fingerprints.test.ts tests\ingest-registry.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 7: Export and commit**

Add to `src/index.ts`:

```ts
export * from "./ingest/fingerprints.js";
export * from "./ingest/registry.js";
```

Commit:

```powershell
git add toolbox/bi-knowledge/src/ingest toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-fingerprints.test.ts toolbox/bi-knowledge/tests/ingest-registry.test.ts
git commit -m "feat(ingest): track source identity" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 3: Stage local and HTTP sources safely

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/signatures.ts`
- Create: `toolbox/bi-knowledge/src/ingest/providers.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-providers.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: `SourceLocator`, size constants, and `hashFile`.
- Produces: `ProviderPolicy`, `StagedSource`, `SourceProvider`, `LocalIngestProvider`, `HttpIngestProvider`, and `verifySupportedSignature`.

- [ ] **Step 1: Write failing tests for size, signature, host allowlist, and streaming hash**

```ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  HttpIngestProvider,
  LocalIngestProvider,
  type ProviderPolicy,
} from "../src/ingest/providers.js";

const policy: ProviderPolicy = {
  maxSourceBytes: 250 * 1024 * 1024,
  allowedHttpHosts: ["knowledge.example.com"],
  maxRedirects: 3,
  requestTimeoutMs: 30_000,
};

describe("ingest providers", () => {
  test("stages a local PNG and hashes exact bytes", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-local-"));
    try {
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
    } finally {
      await rm(root, { recursive: true, force: true });
    }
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
```

- [ ] **Step 2: Run the test and confirm the missing-module failure**

Run:

```powershell
bun test tests\ingest-providers.test.ts
```

Expected: FAIL because `providers.js` does not exist.

- [ ] **Step 3: Implement explicit signature compatibility**

`verifySupportedSignature(filePath, extension)` must inspect a bounded prefix and
return one of the approved MIME types. Use exact signatures:

- PDF: `%PDF-`
- PNG: `89 50 4E 47 0D 0A 1A 0A`
- JPEG: `FF D8 FF`
- DOCX, PPTX, XLSX: ZIP signature `50 4B 03 04` plus matching approved extension
- HTML: decoded prefix containing `<!doctype html`, `<html`, or a recognized HTML
  root element
- CSV, TXT, Markdown: valid UTF-8 text without NUL bytes

Reject extension/signature conflicts and executable signatures. Do not execute
or expand ZIP entries in this task.

Expose:

```ts
export type SupportedMimeType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "text/csv"
  | "text/html"
  | "text/plain"
  | "text/markdown"
  | "image/png"
  | "image/jpeg";

export function verifySupportedSignature(
  filePath: string,
  extension: string,
): Promise<SupportedMimeType>;
```

- [ ] **Step 4: Implement local and bounded HTTP staging**

Use these interfaces:

```ts
export interface ProviderPolicy {
  maxSourceBytes: number;
  allowedHttpHosts: readonly string[];
  maxRedirects: number;
  requestTimeoutMs: number;
}

export interface StagedSource {
  locator: SourceLocator;
  originalLocator: string;
  canonicalLocator: string;
  stagedPath: string;
  title: string;
  extension: string;
  mimeType: SupportedMimeType;
  byteSize: number;
  rawSha256: string;
  providerItemId: string | null;
  repository: string | null;
  refOrCommit: string | null;
  gitObjectId: string | null;
  etag: string | null;
  lastModified: string | null;
  sourceDate: string | null;
}

export interface SourceProvider<T extends SourceLocator = SourceLocator> {
  stage(locator: T, stageRoot: string): Promise<StagedSource>;
}

export class ProviderStageError extends Error {
  public constructor(
    message: string,
    public readonly retainedInputPath: string | null,
  ) {
    super(message);
  }
}
```

Local staging must copy with Node streams, enforce size before and during copy,
verify signature, hash the staged bytes, and never mutate the source path. A
completed transfer with an unsupported, encrypted, or mismatched signature must
throw `ProviderStageError` with the retained staged path.

HTTP staging must:

- reject non-HTTPS locators;
- enforce the host allowlist before every request and redirect;
- use manual redirects with the configured bound;
- enforce `Content-Length` when present and streamed bytes always;
- abort at the configured timeout;
- record original URL, final URL, ETag, Last-Modified, and response MIME;
- remove an incomplete transfer after network or byte-limit failure;
- retain a fully downloaded file that fails format validation and return its path
  through `ProviderStageError`.

- [ ] **Step 5: Run provider tests and compile**

Run:

```powershell
bun test tests\ingest-providers.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 6: Export and commit**

Add:

```ts
export * from "./ingest/providers.js";
export * from "./ingest/signatures.js";
```

Commit:

```powershell
git add toolbox/bi-knowledge/src/ingest toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-providers.test.ts
git commit -m "feat(ingest): stage approved sources" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 4: Add Azure DevOps Git and Wiki acquisition

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/ado-provider.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-ado-provider.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: `getAzureCliAccessToken`, `SourceProvider`, `ProviderPolicy`, `StagedSource`, and ADO source locators.
- Produces: `AzureDevOpsIngestProvider`.

- [ ] **Step 1: Write failing ADO tests**

```ts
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
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-ado-provider.test.ts
```

Expected: FAIL because `ado-provider.js` does not exist.

- [ ] **Step 3: Implement ADO Items API streaming**

Build the Items API URL from encoded organization, project, repository, path, and
ref. Set:

```text
download=true
includeContentMetadata=true
versionDescriptor.version=<ref-without-refs/heads/>
versionDescriptor.versionType=branch
api-version=7.1
```

Acquire the existing Azure CLI ADO token, stream bytes to staging, enforce the
same byte limits and signature checks as local/HTTP providers, and capture
repository, ref, object ID response metadata when present. Classify 401, 403,
404, network, malformed, and unknown failures with an `[ado_ingest:<code>]`
prefix. Never fall back to local content or a prior successful body.

- [ ] **Step 4: Run ADO tests with source-adapter regression tests**

Run:

```powershell
bun test tests\ingest-ado-provider.test.ts tests\source.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 5: Export and commit**

Add:

```ts
export * from "./ingest/ado-provider.js";
```

Commit:

```powershell
git add toolbox/bi-knowledge/src/ingest/ado-provider.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-ado-provider.test.ts
git commit -m "feat(ingest): acquire ADO evidence" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 5: Coordinate batches, lifecycle, and staged-file cleanup

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/batch.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-batch.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: provider implementations, `JsonlIngestRegistry`, batch contracts, and fingerprints.
- Produces: `IngestBatchCoordinator.prepare`, `markConverting`, `markConversionDurable`, `markFailed`, and `discardStagedSource`.

- [ ] **Step 1: Write failing tests for partial batches, exact reuse, and safe cleanup**

```ts
import { describe, expect, test } from "bun:test";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { IngestBatchCoordinator } from "../src/ingest/batch.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";

describe("ingest batch coordinator", () => {
  test("continues independent files and retains failed staged inputs", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-batch-"));
    try {
      const good = path.join(root, "good.md");
      const bad = path.join(root, "bad.pdf");
      await writeFile(good, "# Good\n\nGoverned evidence.", "utf8");
      await writeFile(bad, "not-a-pdf", "utf8");
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);
      const result = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
        created_at: "2026-07-27T10:00:00.000Z",
        sources: [
          { locator: { kind: "local", path: good } },
          { locator: { kind: "local", path: bad } },
        ],
      });

      expect(result.requests).toHaveLength(1);
      expect(result.failures).toHaveLength(1);
      await expect(access(result.failures[0]!.retainedInputPath)).resolves.toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run and confirm the missing coordinator failure**

Run:

```powershell
bun test tests\ingest-batch.test.ts
```

Expected: FAIL because `batch.js` does not exist.

- [ ] **Step 3: Implement explicit transition policy**

Define one map and reject all unlisted transitions:

```ts
const allowedTransitions: Readonly<Record<SourceStatus, readonly SourceStatus[]>> = {
  discovered: ["fingerprinted", "failed"],
  fingerprinted: ["already-ingested", "converting", "needs-review", "failed"],
  "already-ingested": ["promotion-proposed", "deferred"],
  converting: ["converted", "needs-review", "failed"],
  converted: ["promotion-proposed", "deferred", "discarded"],
  "needs-review": ["converting", "deferred", "discarded"],
  failed: ["converting", "discarded"],
  "promotion-proposed": ["promoted", "deferred", "discarded"],
  promoted: [],
  deferred: ["promotion-proposed", "discarded"],
  discarded: [],
};
```

Every transition appends a durable registry event before returning success.

- [ ] **Step 4: Implement batch preparation and exact-ingest reuse**

`prepare(batch)` must:

1. parse `ingestBatchSchema`;
2. create `staging/<ingest-id>/`;
3. stage each source independently;
4. stop before conversion when the same canonical locator and raw hash already
   exist in the registry;
5. create a `ConversionRequest` for every new or changed source;
6. retain failed staged inputs and include them in `failures`;
7. enforce total staged bytes at 2 GB even when provider lengths were absent;
8. write `ingest/batches/<ingest-id>/manifest.yaml` atomically.

Expose:

```ts
export interface ConversionRequest {
  ingestId: string;
  sourceId: string;
  sourceVersionId: string;
  stagedPath: string;
  envelopePath: string;
  requestedFormat: string;
}

export interface PreparedBatch {
  requests: ConversionRequest[];
  reused: Array<{ sourceId: string; sourceVersionId: string }>;
  failures: Array<{ locator: SourceLocator; message: string; retainedInputPath: string }>;
}
```

- [ ] **Step 5: Implement deletion checkpoint methods**

`markConversionDurable` may remove a staged binary only after:

- the snapshot exists;
- `hashFile(snapshotPath)` equals the envelope's `markdown_sha256`;
- the envelope parses through `sourceEnvelopeSchema`;
- the conversion report contains the source version;
- the registry append reaches durable storage.

`markFailed` retains the staged binary. `discardStagedSource` requires an explicit
source version and records `discarded` before removing the owned staged file.
Resolve and verify every deletion path remains under the configured staging root.

- [ ] **Step 6: Run tests and compile**

Run:

```powershell
bun test tests\ingest-batch.test.ts tests\ingest-registry.test.ts tests\ingest-providers.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 7: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/batch.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-batch.test.ts
git commit -m "feat(ingest): coordinate durable batches" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 6: Define the Copilot conversion handoff and format validation

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/conversion.ts`
- Create: `toolbox/bi-knowledge/templates/copilot-ingest-instructions.md`
- Create: `toolbox/bi-knowledge/templates/ingest-batch.example.yaml`
- Create: `toolbox/bi-knowledge/tests/ingest-conversion.test.ts`
- Create: `toolbox/bi-knowledge/tests/fixtures/ingest/converted-policy.md`
- Create: `toolbox/bi-knowledge/tests/fixtures/ingest/converted-flow.md`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: `ConversionRequest`, `ConversionSubmission`, safety scanner, fingerprints, and source envelopes.
- Produces: `writeConversionRequest`, `finalizeConversionSubmission`, and format-specific coverage findings.

- [ ] **Step 1: Write failing conversion validation tests**

```ts
import { describe, expect, test } from "bun:test";

import { validateConversionContent } from "../src/ingest/conversion.js";

describe("Copilot conversion validation", () => {
  test("requires image relationships and uncertainty accounting", () => {
    const issues = validateConversionContent(
      "image/png",
      "# Support flow\n\n## Visible text\n\nIntake\n\n## Narrative\n\nA case starts at intake.",
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "converted-flow.md",
        summary: "The diagram shows the beginning of a support flow.",
        warnings: [],
        uncertainties: [],
        image_analysis: {
          visible_text: ["Intake"],
          nodes: ["Intake"],
          connections: [],
          groups: [],
        },
      },
    );
    expect(issues.map((issue) => issue.code)).toContain("image_uncertainty_missing");
  });

  test("blocks unsafe extracted content before Git persistence", () => {
    const issues = validateConversionContent(
      "text/markdown",
      `# Secret\n\npassword=${"x".repeat(20)}`,
      {
        source_id: "source:11111111-1111-4111-8111-111111111111",
        source_version_id: "source-version:22222222-2222-4222-8222-222222222222",
        copilot_product: "github-copilot",
        session_id: null,
        markdown_path: "unsafe.md",
        summary: "The source contains operational configuration information.",
        warnings: [],
        uncertainties: [],
        image_analysis: null,
      },
    );
    expect(issues.some((issue) => issue.code === "unsafe_password")).toBe(true);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-conversion.test.ts
```

Expected: FAIL because `conversion.js` does not exist.

- [ ] **Step 3: Implement file-based Copilot handoff**

`writeConversionRequest` writes a JSON request under
`ingest/batches/<ingest-id>/requests/<source-version-id>.json`. It includes:

- staged path;
- verified MIME type;
- required Markdown sections for that format;
- source and output size limits;
- explicit instruction to use only the selected Copilot product and available
  tools;
- explicit instruction not to invent unreadable content;
- output paths for Markdown and `ConversionSubmission` JSON.

It does not call any model or cloud conversion API.

- [ ] **Step 4: Implement format coverage and durable finalization**

`validateConversionContent(mimeType, markdown, submission)` returns structured
`ValidationIssue[]`. Enforce:

- non-empty Markdown with at least one heading;
- summary length and source IDs through the schema;
- page/slide/sheet boundary markers for PDF, PPTX, and XLSX;
- table truncation notices when configured bounds are reached;
- visible text, nodes, connections, groups, and uncertainty accounting for
  PNG/JPEG;
- no scripts or active HTML;
- existing secret and sensitive-content checks;
- no success when the source is encrypted, unreadable, or unsupported.

`finalizeConversionSubmission` writes snapshot and envelope to a temporary
directory, computes all three hashes and SimHash, validates, renames atomically
into `ingest/snapshots/<source-id>/`, reopens and verifies hashes, appends
`converted`, writes the report row, and only then asks the batch coordinator to
remove the staged binary.

- [ ] **Step 5: Write the Copilot instructions and batch example**

The instruction template must tell Copilot:

1. process one prepared request at a time;
2. use MarkItDown-compatible tools for document structure when available;
3. inspect images and slides with multimodal capabilities;
4. preserve full extracted content rather than summary alone;
5. separate visible text, structured relationships, narrative, and uncertainty;
6. avoid unsupported claims;
7. write the requested Markdown and JSON paths;
8. run `ingest finalize` after each source;
9. stop and retain input when validation fails;
10. never edit `domains/` during conversion.

The example batch must contain one local Markdown source, one HTTPS PDF, and one
ADO Wiki PNG using the exact locator schema.

- [ ] **Step 6: Run conversion tests and compile**

Run:

```powershell
bun test tests\ingest-conversion.test.ts tests\contracts.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 7: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/conversion.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/templates toolbox/bi-knowledge/tests/ingest-conversion.test.ts toolbox/bi-knowledge/tests/fixtures/ingest
git commit -m "feat(ingest): validate Copilot conversion" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 7: Detect revisions and near-duplicate evidence

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/duplicates.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-duplicates.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: registry events, source envelopes, normalized hashes, SimHash distance, and optional current `CatalogBuild`.
- Produces: `analyzeDuplicates` and `DuplicateCandidate`.

- [ ] **Step 1: Write failing layered-deduplication tests**

```ts
import { describe, expect, test } from "bun:test";

import { analyzeDuplicates } from "../src/ingest/duplicates.js";

describe("duplicate analysis", () => {
  test("distinguishes exact, revisions, formatting variants, and near matches", () => {
    const candidates = analyzeDuplicates(
      {
        sourceId: "source:new",
        canonicalLocator: "https://knowledge.example.com/policy",
        rawSha256: "a".repeat(64),
        normalizedTextSha256: "b".repeat(64),
        simHash: "simhash64:v1:0000000000000000",
      },
      [
        {
          sourceId: "source:exact",
          canonicalLocator: "https://other.example.com/copy",
          rawSha256: "a".repeat(64),
          normalizedTextSha256: "b".repeat(64),
          simHash: "simhash64:v1:0000000000000000",
        },
        {
          sourceId: "source:revision",
          canonicalLocator: "https://knowledge.example.com/policy",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "d".repeat(64),
          simHash: "simhash64:v1:000000000000000f",
        },
      ],
      8,
    );

    expect(candidates.find((item) => item.sourceId === "source:exact")?.kind).toBe(
      "already-ingested",
    );
    expect(candidates.find((item) => item.sourceId === "source:revision")?.kind).toBe(
      "new-version",
    );
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-duplicates.test.ts
```

Expected: FAIL because `duplicates.js` does not exist.

- [ ] **Step 3: Implement ordered candidate classification**

Use this exact precedence:

1. same raw SHA-256 -> `already-ingested`;
2. same canonical provider identity with changed raw hash -> `new-version`;
3. same normalized-text SHA-256 -> `format-variant`;
4. SimHash distance at or below configurable threshold -> `possible-duplicate`;
5. no candidate.

Expose:

```ts
export interface DuplicateFingerprint {
  sourceId: string;
  canonicalLocator: string;
  rawSha256: string;
  normalizedTextSha256: string;
  simHash: string;
}

export interface DuplicateCandidate {
  sourceId: string;
  kind: "already-ingested" | "new-version" | "format-variant" | "possible-duplicate";
  evidence: string[];
  simHashDistance: number | null;
}

export function analyzeDuplicates(
  current: DuplicateFingerprint,
  known: readonly DuplicateFingerprint[],
  maxSimHashDistance: number,
): DuplicateCandidate[];
```

Sort by classification precedence, distance, then source ID. Never return a
merge decision. Add a conversion-report field where Copilot records the human
classification `duplicate`, `revision`, `complementary`, or `unrelated`.

- [ ] **Step 4: Run duplicate, registry, and fingerprint tests**

Run:

```powershell
bun test tests\ingest-duplicates.test.ts tests\ingest-fingerprints.test.ts tests\ingest-registry.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 5: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/duplicates.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-duplicates.test.ts
git commit -m "feat(ingest): flag evidence overlap" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 8: Build review packages and promotion proposals

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/promotion.ts`
- Create: `toolbox/bi-knowledge/src/ingest/reports.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-promotion.test.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`

**Interfaces:**
- Consumes: converted source envelopes, snapshots, duplicate candidates, current catalog, and existing page schemas.
- Produces: `buildPromotionProposal(input: PromotionProposalInput): Promise<PromotionProposalResult>`, `validatePromotionProposal`, and `buildIngestReport`.

- [ ] **Step 1: Write failing promotion-boundary tests**

```ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { buildPromotionProposal } from "../src/ingest/promotion.js";

describe("promotion proposal", () => {
  test("writes proposals under ingest and never edits domains", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-promotion-"));
    try {
      const result = await buildPromotionProposal({
        repositoryRoot: root,
        ingestId: "ingest:11111111-1111-4111-8111-111111111111",
        domainId: "customer-support",
        section: "concepts",
        page: {
          type: "business-concept",
          title: "Escalated case",
          description: "Defines when a support case enters escalation.",
          knowledge_id: "support.concept.escalated-case",
          owner: "owner@example.com",
          last_reviewed: "2026-07-27",
          tags: ["support", "escalation"],
          related: [],
          sources: ["source:22222222-2222-4222-8222-222222222222"],
          aliases: [],
        },
        body: "# Escalated case\n\nA case is escalated after the approved threshold.",
        evidence: {
          sourceVersionIds: ["source-version:33333333-3333-4333-8333-333333333333"],
          providerStatus: "provider_changed",
          warnings: ["Provider content changed after conversion."],
          duplicateDecisions: [],
        },
        sourceReference: {
          type: "source-reference",
          title: "Support escalation policy source",
          description: "Accepted evidence for the support escalation policy.",
          knowledge_id: "source:22222222-2222-4222-8222-222222222222",
          owner: "owner@example.com",
          last_reviewed: "2026-07-27",
          tags: ["support", "source"],
          related: [],
          sources: [],
          aliases: [],
          source_url: "https://dev.azure.com/MSSCOE/MSS%20COE/_git/MSS%20COE%20Wiki",
          captured_on: "2026-07-27",
          classification: "Internal",
        },
      });

      expect(result.proposedPath).toContain(path.join("ingest", "batches"));
      expect(result.proposedPath).not.toContain(path.join(root, "domains"));
      expect(result.referencePath).toContain(path.join("references"));
      expect(await readFile(result.reviewPath, "utf8")).toContain("provider_changed");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-promotion.test.ts
```

Expected: FAIL because `promotion.js` does not exist.

- [ ] **Step 3: Implement proposal output with explicit evidence**

Expose these exact boundaries:

```ts
import type { PageFrontmatter } from "../contracts.js";
import type { DuplicateCandidate } from "./duplicates.js";

export type SourceReferenceFrontmatter = Extract<
  PageFrontmatter,
  { type: "source-reference" }
>;
export type BusinessPageFrontmatter = Exclude<
  PageFrontmatter,
  SourceReferenceFrontmatter
>;

export interface PromotionEvidence {
  sourceVersionIds: readonly string[];
  providerStatus:
    | "verified"
    | "provider_changed"
    | "provider_unavailable"
    | "provider_unverifiable";
  warnings: readonly string[];
  duplicateDecisions: readonly DuplicateCandidate[];
}

export interface PromotionProposalInput {
  repositoryRoot: string;
  ingestId: string;
  domainId: string;
  section: "concepts" | "processes" | "rules" | "events";
  page: BusinessPageFrontmatter;
  body: string;
  evidence: PromotionEvidence;
  sourceReference: SourceReferenceFrontmatter;
}

export interface PromotionProposalResult {
  proposedPath: string;
  referencePath: string;
  reviewPath: string;
}

export function buildPromotionProposal(
  input: PromotionProposalInput,
): Promise<PromotionProposalResult>;
```

`buildPromotionProposal` must:

- validate frontmatter with the existing `pageFrontmatterSchema`;
- require every source ID to resolve to an accepted snapshot;
- generate one `source-reference` proposal under the domain's proposed
  `references/` folder for every source ID used by a business page;
- require a reviewer-supplied HTTPS source permalink, captured date, and
  classification when the original locator is local and has no durable URL;
- compare the proposed knowledge ID with the current catalog;
- write only beneath
  `ingest/batches/<ingest-id>/promotion/proposed-pages/domains/<domain>/<section>/`;
- write a sibling review JSON containing source versions, duplicate decisions,
  provider status, warnings, uncertainties, owner, and reviewer group;
- reject case-insensitive path collisions;
- write atomically and verify after writing.

`validatePromotionProposal` must reject any proposal without a domain reviewer,
without source evidence, with unresolved duplicate candidates, or with hidden
provider warnings.

- [ ] **Step 4: Implement honest batch reports**

`buildIngestReport` must include:

- counts by status and format;
- all source IDs and final states;
- input and Markdown bytes;
- provider calls and failures;
- duplicate candidates and reviewer decisions;
- warnings, uncertainties, truncations, and skipped elements;
- staged cleanup results;
- proposed domain and knowledge IDs;
- elapsed time and peak RSS.

Set `complete: true` only when every source has an explicit terminal state.
Never label a partial batch as fully successful.

- [ ] **Step 5: Run promotion and governed-build regression tests**

Run:

```powershell
bun test tests\ingest-promotion.test.ts tests\build.test.ts tests\projections.test.ts
npm run compile
```

Expected: all pass and no proposed page appears under the fixture's `domains/`.

- [ ] **Step 6: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/promotion.ts toolbox/bi-knowledge/src/ingest/reports.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/tests/ingest-promotion.test.ts
git commit -m "feat(ingest): prepare review proposals" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 9: Expose the ingest workflow through the CLI and pipeline

**Files:**
- Modify: `toolbox/bi-knowledge/src/cli.ts`
- Modify: `toolbox/bi-knowledge/package.json`
- Modify: `toolbox/bi-knowledge/azure-pipelines.yml`
- Modify: `toolbox/bi-knowledge/README.md`
- Modify: `.gitignore`
- Create: `toolbox/bi-knowledge/tests/ingest-cli.test.ts`

**Interfaces:**
- Consumes: all ingest APIs from Tasks 1-8.
- Produces: `ingest-prepare`, `ingest-finalize`, `ingest-analyze`, `ingest-propose`, `ingest-validate`, and `ingest-cleanup` CLI commands.

- [ ] **Step 1: Write failing CLI integration tests**

Refactor `runCli` to return an exit code and use this exact injectable output
boundary so tests do not mutate global process state:

```ts
export interface CliIo {
  stdout(line: string): void;
  stderr(line: string): void;
}

export async function runCli(
  argv: string[] = process.argv,
  io: CliIo = {
    stdout: (line) => console.log(line),
    stderr: (line) => console.error(line),
  },
): Promise<number>;
```

Replace action-level `console.log`, `console.error`, and `process.exitCode`
assignments with `io.stdout`, `io.stderr`, and a function-local exit code. Guard
the module entry point so importing `runCli` in a test does not execute it:

```ts
import { pathToFileURL } from "node:url";

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  process.exitCode = await runCli();
}
```

Test:

```ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runCli } from "../src/cli.js";

describe("ingest CLI", () => {
  test("prepares a local Markdown conversion request", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-cli-"));
    try {
      const sourcePath = path.join(root, "source.md");
      const manifestPath = path.join(root, "batch.yaml");
      await writeFile(sourcePath, "# Source\n\nPolicy evidence.", "utf8");
      await writeFile(
        manifestPath,
        [
          'schema_version: "1.0"',
          "ingest_id: ingest:11111111-1111-4111-8111-111111111111",
          "created_at: 2026-07-27T10:00:00.000Z",
          "sources:",
          "  - locator:",
          "      kind: local",
          `      path: "${sourcePath.replace(/\\/g, "\\\\")}"`,
        ].join("\n"),
        "utf8",
      );

      const lines: string[] = [];
      await runCli(
        ["node", "cli", "ingest-prepare", "--manifest", manifestPath, "--workspace", root],
        { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      );
      expect(lines.join("\n")).toContain('"requests"');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run and confirm command failure**

Run:

```powershell
bun test tests\ingest-cli.test.ts
```

Expected: FAIL because `ingest-prepare` is not registered.

- [ ] **Step 3: Add six explicit ingest commands**

Add:

```text
ingest-prepare  --manifest <yaml> --workspace <path>
ingest-finalize --submission <json> --workspace <path>
ingest-analyze  --ingest-id <id> --workspace <path> [--catalog <json>]
ingest-propose  --proposal <yaml> --workspace <path> [--catalog <json>]
ingest-validate --source <repository-root>
ingest-cleanup  --ingest-id <id> --source-version <id> --workspace <path>
```

Rules:

- parse YAML and JSON through strict schemas;
- print machine-readable JSON;
- set exit code 1 for errors or incomplete validation;
- never default workspace paths outside the current repository;
- require explicit source version for cleanup;
- never expose a command that writes directly to `domains/`;
- preserve the existing validate, build, MCP, and freshness commands.

- [ ] **Step 4: Add ingest validation to CI without publishing drafts**

In the Validate stage, after the existing governed validation, add:

```yaml
- script: node dist/cli.js ingest-validate --source "$(knowledgeRoot)"
  displayName: Validate ingest evidence
  workingDirectory: "$(toolRoot)"
```

The command returns success when `ingest/` does not exist. The Publish stage
continues to publish only governed Wiki/catalog/report artifacts.

- [ ] **Step 5: Document the operator flow and ignore local staging**

Add `.bi-knowledge-staging/` and `.superpowers/` to `.gitignore`. Document:

1. create a batch manifest;
2. run `ingest-prepare`;
3. ask Copilot to follow `templates/copilot-ingest-instructions.md`;
4. run `ingest-finalize` per source;
5. run `ingest-analyze`;
6. review and run `ingest-propose`;
7. copy approved proposed pages into a feature branch only after human approval;
8. open the normal domain-reviewed PR.

State clearly that no upstream source is deleted and no separate AI service is
called.

- [ ] **Step 6: Run focused and full checks**

Run:

```powershell
bun test tests\ingest-cli.test.ts tests\contract-parity.test.ts
npm run check
npm run build
```

Expected: all tests pass, TypeScript compiles, and the MCP contract still exposes
exactly six tools.

- [ ] **Step 7: Commit**

```powershell
git add .gitignore toolbox/bi-knowledge/src/cli.ts toolbox/bi-knowledge/package.json toolbox/bi-knowledge/azure-pipelines.yml toolbox/bi-knowledge/README.md toolbox/bi-knowledge/tests/ingest-cli.test.ts
git commit -m "feat(ingest): expose reviewed workflow" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 10: Add the reproducible 1,000-file pressure harness

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/soak.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-soak.test.ts`
- Create: `toolbox/bi-knowledge/tests/fixtures/ingest/recorded-responses.json`
- Modify: `toolbox/bi-knowledge/src/cli.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`
- Modify: `toolbox/bi-knowledge/package.json`

**Interfaces:**
- Consumes: batch coordinator, recorded conversion submissions, registry, duplicate analyzer, and reports.
- Produces: `generateSoakCorpus`, `runIngestSoak`, `ingest-soak` CLI command, and `test:ingest-soak` script.

- [ ] **Step 1: Write a small failing soak test using the production runner**

```ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { generateSoakCorpus, runIngestSoak } from "../src/ingest/soak.js";

describe("ingest soak runner", () => {
  test("accounts for every source across resumable batches", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-soak-"));
    try {
      const corpus = await generateSoakCorpus(root, {
        files: 40,
        bytes: 8 * 1024 * 1024,
        images: 8,
        exactDuplicates: 4,
        nearDuplicates: 4,
      });
      const report = await runIngestSoak(corpus, {
        batchSize: 20,
        interruptAfterSources: 17,
        resume: true,
      });
      expect(report.accountedSources).toBe(40);
      expect(report.duplicateRegistryRecords).toBe(0);
      expect(report.resumed).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-soak.test.ts
```

Expected: FAIL because `soak.js` does not exist.

- [ ] **Step 3: Implement deterministic corpus generation**

Use a seeded PRNG and stream files to disk. The production profile must create
exactly:

- 1,000 files;
- 2 GB total bytes;
- 200 PNG/JPEG files;
- at least one sample of every supported format;
- 50 exact duplicates with different names;
- 50 formatting-only variants;
- 50 provider revisions;
- 100 near-duplicate pairs;
- 20 unrelated same-title pairs;
- corrupt, encrypted-marker, unsupported, and oversized records;
- image sidecar truth for nodes, labels, connections, and ambiguous elements.

The harness may use container-signature fixtures with recorded Copilot responses;
it must not claim those synthetic files test Office rendering quality.

- [ ] **Step 4: Implement repeatable soak execution and metrics**

Run batches of at most 20 through the real coordinator, registry, finalizer,
duplicate analyzer, and report builder while replacing only Copilot conversion
with recorded submissions.

Measure:

- accounted sources;
- duplicate registry records and promotion paths;
- exact-duplicate precision/recall;
- near-duplicate candidate recall;
- interruptions and successful resume;
- snapshot hash failures;
- elapsed milliseconds;
- `process.memoryUsage().rss` peak sampled every second.

Exit nonzero unless:

- all 1,000 sources are accounted;
- exact duplicate detection is 100%;
- near-duplicate candidate recall is at least 95%;
- no duplicate records or promotion paths exist;
- resume loses or repeats no successful source;
- every snapshot hash verifies;
- peak RSS is below 1.5 GB;
- elapsed time is below 30 minutes on the documented 4-core/16-GB baseline.

- [ ] **Step 5: Add isolated script and CLI command**

Add:

```json
"test:ingest-soak": "bun test tests/ingest-soak.test.ts --timeout 1800000"
```

Add:

```text
ingest-soak --workspace <path> --profile production --report <json>
```

Do not run the 2-GB profile in `npm run check`; CI or an operator invokes it
explicitly on suitable storage.

- [ ] **Step 6: Run the small profile, then the production profile**

Run:

```powershell
bun test tests\ingest-soak.test.ts
npm run build
node dist\cli.js ingest-soak --workspace "$env:TEMP\bi-knowledge-soak" --profile production --report "$env:TEMP\bi-knowledge-soak-report.json"
```

Expected: the focused test passes; the production report satisfies every gate
and records OS, storage path, CPU count, total memory, Node, Bun, and tool
versions.

- [ ] **Step 7: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/soak.ts toolbox/bi-knowledge/src/cli.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/package.json toolbox/bi-knowledge/tests/ingest-soak.test.ts toolbox/bi-knowledge/tests/fixtures/ingest/recorded-responses.json
git commit -m "test(ingest): add pressure harness" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 11: Add the live Copilot quality evaluation

**Files:**
- Create: `toolbox/bi-knowledge/src/ingest/evaluation.ts`
- Create: `toolbox/bi-knowledge/tests/ingest-evaluation.test.ts`
- Create: `toolbox/bi-knowledge/templates/ingest-evaluation-rubric.yaml`
- Modify: `toolbox/bi-knowledge/src/cli.ts`
- Modify: `toolbox/bi-knowledge/src/index.ts`
- Modify: `toolbox/bi-knowledge/README.md`

**Interfaces:**
- Consumes: 100 finalized live conversion submissions, source truth annotations, and the approved quality thresholds.
- Produces: `scoreLiveEvaluation`, `ingest-evaluate` CLI command, and a machine-readable quality report.

- [ ] **Step 1: Write failing rubric-scoring tests**

```ts
import { describe, expect, test } from "bun:test";

import { scoreLiveEvaluation } from "../src/ingest/evaluation.js";

describe("live Copilot evaluation", () => {
  test("fails when diagram relationship precision misses the gate", () => {
    const result = scoreLiveEvaluation([
      {
        sourceId: "source:1",
        provenanceComplete: true,
        expectedStructures: 10,
        representedStructures: 10,
        readableDiagramLabels: 10,
        recoveredDiagramLabels: 9,
        assertedRelationships: 10,
        correctRelationships: 8,
        summarySupported: true,
        uncertaintyComplete: true,
      },
    ]);
    expect(result.metrics.diagramRelationshipPrecision).toBe(0.8);
    expect(result.passed).toBe(false);
    expect(result.failedGates).toContain("diagram_relationship_precision");
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```powershell
bun test tests\ingest-evaluation.test.ts
```

Expected: FAIL because `evaluation.js` does not exist.

- [ ] **Step 3: Implement exact quality gates**

Score:

- provenance completeness: 100%;
- structural page/slide/sheet coverage: at least 98%;
- diagram visible-text recall: at least 90%;
- asserted diagram relationship precision: at least 90%;
- summaries without unsupported claims: at least 95%;
- uncertainty accounting for unreadable or ambiguous elements: 100%.

Reject division-by-zero as `not_measured`, not as a passing value. Require
exactly 100 evaluated files and at least 20 diagram or slide-image files for the
production evaluation command.

- [ ] **Step 4: Add the human rubric template**

Define one YAML record per source with:

```yaml
source_id: source:11111111-1111-4111-8111-111111111111
provenance_complete: true
expected_structures: 20
represented_structures: 20
readable_diagram_labels: 12
recovered_diagram_labels: 11
asserted_relationships: 10
correct_relationships: 9
summary_supported: true
uncertainty_complete: true
reviewer: reviewer@example.com
reviewed_at: 2026-07-27T10:00:00Z
notes: ""
```

Validate reviewer and timestamp. Preserve per-source findings in the report.

- [ ] **Step 5: Add the evaluation command and operating guide**

Add:

```text
ingest-evaluate --workspace <path> --rubric <yaml> --report <json>
```

Document how to:

1. point at the user's local Wiki checkout;
2. select 100 representative files with at least 20 diagrams;
3. process them in five or more Copilot batches;
4. record Copilot product, session IDs when available, tools, and date;
5. have a human score the rubric;
6. run the command and inspect failed gates.

Do not hardcode the Wiki path; request it when execution reaches this task.

- [ ] **Step 6: Run tests and compile**

Run:

```powershell
bun test tests\ingest-evaluation.test.ts
npm run compile
```

Expected: all pass.

- [ ] **Step 7: Export and commit**

```powershell
git add toolbox/bi-knowledge/src/ingest/evaluation.ts toolbox/bi-knowledge/src/cli.ts toolbox/bi-knowledge/src/index.ts toolbox/bi-knowledge/templates/ingest-evaluation-rubric.yaml toolbox/bi-knowledge/tests/ingest-evaluation.test.ts toolbox/bi-knowledge/README.md
git commit -m "test(ingest): score live conversions" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

### Task 12: Verify the full governed boundary end to end

**Files:**
- Create: `toolbox/bi-knowledge/tests/ingest-e2e.test.ts`
- Modify: `toolbox/bi-knowledge/README.md`
- Modify: `designs/ms-bi-domain-knowledge/IMPLEMENTATION.md`

**Interfaces:**
- Consumes: the complete ingest workflow and the existing compiler.
- Produces: end-to-end evidence that mixed-format drafts cannot bypass review or alter generated projections before promotion.

- [ ] **Step 1: Write an end-to-end boundary test**

The test must:

1. create a local Markdown source and PNG flow fixture;
2. prepare both in one batch;
3. finalize recorded Copilot conversions;
4. detect a seeded near-duplicate;
5. write one promotion proposal;
6. assert the proposal exists under `ingest/`;
7. run `loadBundle` against the repository root;
8. assert the governed catalog remains unchanged;
9. copy the reviewed proposal into a temporary `domains/` tree;
10. validate and build projections;
11. assert provenance and freshness appear in the resulting catalog.

Use temporary directories and remove them in `finally`.

- [ ] **Step 2: Run the end-to-end test and confirm any missing integration**

Run:

```powershell
bun test tests\ingest-e2e.test.ts
```

Expected: PASS because Tasks 1-11 already expose every integration seam used by
the test.

- [ ] **Step 3: Update implementation and operating documentation**

Document:

- input, conversion, quarantine, duplicate, promotion, and publication flow;
- all six ingest commands;
- supported formats and explicit non-support;
- deletion and provider-drift semantics;
- registry and snapshot layout;
- source classification attestation;
- pressure and live-evaluation commands;
- the fact that `npm run check` excludes the 2-GB profile;
- how promotion remains subject to domain review and the existing validator.

- [ ] **Step 4: Run the full verification set**

Run:

```powershell
npm run check
npm run build
bun test tests\ingest-e2e.test.ts
node dist\cli.js validate --source tests\fixtures\valid
```

Expected:

- all existing and new tests pass;
- strict TypeScript compilation passes;
- CLI build passes;
- the existing valid domain fixture remains valid;
- the MCP contract still exposes exactly six tools.

- [ ] **Step 5: Inspect scope and generated-file hygiene**

Run:

```powershell
git diff --check
git status --short
git diff --stat
```

Expected: no whitespace errors, no staged binaries, no generated `dist/`, no
local staging, and only planned source, test, template, pipeline, and
documentation changes.

- [ ] **Step 6: Commit the end-to-end boundary**

```powershell
git add toolbox/bi-knowledge/tests/ingest-e2e.test.ts toolbox/bi-knowledge/README.md designs/ms-bi-domain-knowledge/IMPLEMENTATION.md
git commit -m "test(ingest): verify governed boundary" -m "Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"
```

---

## Execution completion gate

Before opening or updating the pull request:

1. Run every focused test listed in Tasks 1-12.
2. Run `npm run check` and `npm run build`.
3. Run the 1,000-file production soak and retain its JSON report outside Git.
4. Obtain the user's local Wiki repository path.
5. Process and score the 100-file live Copilot evaluation.
6. Confirm no original provider source was deleted.
7. Confirm no failed staged source was deleted without an explicit cleanup
   event.
8. Confirm no draft changed `domains/` before promotion.
9. Confirm no source snapshot with a safety error entered Git.
10. Request a code review against the approved specification before declaring
    completion.
