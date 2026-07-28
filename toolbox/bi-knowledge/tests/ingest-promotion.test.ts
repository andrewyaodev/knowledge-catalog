import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { access, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { stringify as stringifyYaml } from "yaml";

import type { SourceEnvelope, SourceStatus } from "../src/ingest/contracts.js";
import { hashText, normalizeExtractedText, simHash64 } from "../src/ingest/fingerprints.js";
import {
  buildPromotionProposal,
  validatePromotionProposal,
  type BusinessPageFrontmatter,
  type PromotionEvidence,
  type PromotionProposalInput,
  type PromotionProposalIO,
  type PromotionReviewDocument,
  type SourceReferenceFrontmatter,
} from "../src/ingest/promotion.js";
import { buildIngestReport, type IngestReportInput } from "../src/ingest/reports.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";

const INGEST_ID = "ingest:11111111-1111-4111-8111-111111111111";
const DOMAIN_ID = "customer-support";
const SRC_A = "source:22222222-2222-4222-8222-222222222222";
const VER_A = "source-version:33333333-3333-4333-8333-333333333333";
const SRC_B = "source:44444444-4444-4444-8444-444444444444";
const VER_B = "source-version:55555555-5555-4555-8555-555555555555";

/** Strips a `prefix:` off an id, mirroring the identically-named helper in `promotion.ts`. */
function idSuffix(prefixedId: string): string {
  const separatorIndex = prefixedId.indexOf(":");
  return separatorIndex === -1 ? prefixedId : prefixedId.slice(separatorIndex + 1);
}

/** Escapes regex metacharacters so a literal field label (e.g. `page.tags[0]`) can be used inside a `RegExp`. */
function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function withTempRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-promotion-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function assertMissing(candidate: string): Promise<void> {
  await expect(access(candidate)).rejects.toThrow();
}

/**
 * Asserts that `candidate` exists and is accessible. Deliberately avoids
 * `expect(access(candidate)).resolves.toBeUndefined()`: this Bun runtime's
 * `fs/promises.access` resolves with `null` rather than `undefined` on
 * success, which is an implementation detail of this Bun build, not a
 * property of the code under test.
 */
async function assertExists(candidate: string): Promise<void> {
  await access(candidate);
}

function referenceFor(
  sourceId: string,
  overrides: Partial<SourceReferenceFrontmatter> = {},
): SourceReferenceFrontmatter {
  return {
    type: "source-reference",
    title: `Source reference for ${idSuffix(sourceId)}`,
    description: "Accepted evidence captured for this source during ingest.",
    knowledge_id: sourceId,
    owner: "owner@example.com",
    last_reviewed: "2026-07-27",
    tags: ["support", "source"],
    related: [],
    sources: [],
    aliases: [],
    source_url: `https://dev.azure.com/example/example/_git/example?path=/${idSuffix(sourceId)}.md`,
    captured_on: "2026-07-27",
    classification: "Internal",
    ...overrides,
  } as SourceReferenceFrontmatter;
}

function basePage(overrides: Partial<BusinessPageFrontmatter> = {}): BusinessPageFrontmatter {
  return {
    type: "business-concept",
    title: "Escalated case",
    description: "Defines when a support case enters escalation.",
    knowledge_id: "support.concept.escalated-case",
    owner: "owner@example.com",
    last_reviewed: "2026-07-27",
    tags: ["support", "escalation"],
    related: [],
    sources: [SRC_A],
    aliases: [],
    ...overrides,
  } as BusinessPageFrontmatter;
}

function baseEvidence(overrides: Partial<PromotionEvidence> = {}): PromotionEvidence {
  return {
    providerStatus: "provider_changed",
    warnings: ["Provider content changed after conversion."],
    uncertainties: [],
    duplicateDecisions: [],
    ...overrides,
  };
}

function baseInput(
  root: string,
  registry: JsonlIngestRegistry,
  overrides: Partial<PromotionProposalInput> = {},
): PromotionProposalInput {
  return {
    repositoryRoot: root,
    ingestId: INGEST_ID,
    domainId: DOMAIN_ID,
    section: "concepts",
    page: basePage(),
    body: "# Escalated case\n\nA case is escalated after the approved threshold is exceeded.",
    evidence: baseEvidence(),
    sourceReferences: [referenceFor(SRC_A)],
    acceptedSnapshots: [{ sourceId: SRC_A, sourceVersionId: VER_A }],
    registry,
    ...overrides,
  };
}

let eventDetailCounter = 0;

async function appendRegistryEvent(
  registry: JsonlIngestRegistry,
  options: {
    sourceId: string;
    sourceVersionId: string;
    ingestId?: string;
    fromStatus?: SourceStatus | null;
    toStatus: SourceStatus;
  },
): Promise<void> {
  eventDetailCounter += 1;
  await registry.append({
    schema_version: "1.0",
    event_id: `event:${randomUUID()}`,
    recorded_at: new Date().toISOString(),
    source_id: options.sourceId,
    source_version_id: options.sourceVersionId,
    ingest_id: options.ingestId ?? INGEST_ID,
    from_status: options.fromStatus ?? null,
    to_status: options.toStatus,
    detail: { seq: eventDetailCounter },
  });
}

interface SeedSnapshotOptions {
  root: string;
  registry: JsonlIngestRegistry;
  sourceId: string;
  sourceVersionId: string;
  ingestId?: string;
  markdown?: string;
  /** When set, this is written to `converted.md` *instead of* `markdown`, deliberately producing a snapshot that no longer hashes to the envelope's recorded `markdown_sha256`. */
  snapshotOverrideMarkdown?: string;
  envelopeOverrides?: Partial<SourceEnvelope>;
  registryStatus?: SourceStatus | null;
  skipRegistryEvent?: boolean;
}

/** Seeds a fully schema-valid, self-consistent accepted snapshot (envelope + sibling `converted.md`) under `<root>/ingest/snapshots/...`, plus (by default) one registry event recording its latest lifecycle status -- real fixture data an end-to-end I3 test can genuinely reopen and reverify, not a mock. */
async function seedAcceptedSnapshot(
  options: SeedSnapshotOptions,
): Promise<{ envelopePath: string; snapshotPath: string }> {
  const {
    root,
    registry,
    sourceId,
    sourceVersionId,
    ingestId = INGEST_ID,
    markdown = `# Snapshot for ${idSuffix(sourceId)}\n\nAccepted content for this source version.`,
    snapshotOverrideMarkdown,
    envelopeOverrides = {},
    registryStatus = "converted",
    skipRegistryEvent = false,
  } = options;

  const snapshotDir = path.join(root, "ingest", "snapshots", idSuffix(sourceId), idSuffix(sourceVersionId));
  await mkdir(snapshotDir, { recursive: true });

  const envelopePath = path.join(snapshotDir, "envelope.json");
  const snapshotPath = path.join(snapshotDir, "converted.md");

  await writeFile(snapshotPath, snapshotOverrideMarkdown ?? markdown, "utf8");

  const envelope: SourceEnvelope = {
    schema_version: "1.0",
    source_id: sourceId,
    source_version_id: sourceVersionId,
    ingest_id: ingestId,
    status: "converted",
    provider: {
      kind: "https",
      original_locator: `https://example.com/${idSuffix(sourceId)}`,
      canonical_locator: `https://example.com/${idSuffix(sourceId)}`,
      provider_item_id: null,
      repository: null,
      ref_or_commit: null,
      git_object_id: null,
      etag: null,
      last_modified: null,
    },
    source: {
      title: `Source ${idSuffix(sourceId)}`,
      mime_type: "text/markdown",
      extension: ".md",
      byte_size: Buffer.byteLength(markdown, "utf8"),
      source_date: "2026-07-20",
      retrieved_at: "2026-07-20T00:00:00.000Z",
      raw_sha256: hashText(markdown),
    },
    conversion: {
      copilot_product: "github-copilot",
      session_id: null,
      converted_at: "2026-07-21T00:00:00.000Z",
      markdown_sha256: hashText(markdown),
      normalized_text_sha256: hashText(normalizeExtractedText(markdown)),
      near_duplicate_fingerprint: simHash64(markdown),
      summary: "A short, schema-valid summary of this accepted snapshot fixture.",
      warnings: [],
      uncertainties: [],
      staged_binary_deleted_at: null,
    },
    promotion: {
      candidate_domain_ids: [],
      candidate_knowledge_ids: [],
      promoted_knowledge_ids: [],
    },
    ...envelopeOverrides,
  } as SourceEnvelope;

  await writeFile(envelopePath, JSON.stringify(envelope, null, 2), "utf8");

  if (!skipRegistryEvent && registryStatus !== null) {
    await appendRegistryEvent(registry, { sourceId, sourceVersionId, ingestId, toStatus: registryStatus });
  }

  return { envelopePath, snapshotPath };
}

/** Opens a fresh registry and seeds one accepted `converted` snapshot for `SRC_A`/`VER_A`, returning both plus a ready-to-use baseline input built on top of them. */
async function setupBaseline(
  root: string,
): Promise<{ registry: JsonlIngestRegistry; input: PromotionProposalInput }> {
  const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
  await seedAcceptedSnapshot({ root, registry, sourceId: SRC_A, sourceVersionId: VER_A });
  return { registry, input: baseInput(root, registry) };
}

function probeSymlinkSupport(): boolean {
  const probeRoot = path.join(os.tmpdir(), `ingest-promotion-symlink-probe-${randomUUID()}`);
  try {
    mkdirSync(probeRoot, { recursive: true });
    const target = path.join(probeRoot, "target");
    mkdirSync(target);
    const link = path.join(probeRoot, "link");
    symlinkSync(target, link, "junction");
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probeRoot, { recursive: true, force: true });
  }
}

const canCreateSymlinks = probeSymlinkSupport();

describe("promotion proposal", () => {
  test("writes proposals under ingest and never edits domains", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);

      const result = await buildPromotionProposal(input);

      expect(result.proposedPath).toContain(path.join("ingest", "batches"));
      expect(result.proposedPath).toContain("promotion");
      expect(result.proposedPath.endsWith(".md")).toBe(true);
      expect(result.referencePaths).toHaveLength(1);
      expect(result.referencePaths[0]).toContain(path.join("promotion", "proposed-pages"));
      expect(result.referencePaths[0]).toContain("references");
      expect(result.reviewPath.endsWith(".review.json")).toBe(true);

      const pageContent = await readFile(result.proposedPath, "utf8");
      expect(pageContent).toContain("Escalated case");

      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;
      expect(review.source_reference_knowledge_ids).toEqual([SRC_A]);
      expect(review.source_version_ids).toEqual([VER_A]);

      await assertMissing(path.join(root, "domains"));
    });
  });

  test("rejects a source reference whose permalink is not HTTPS", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      (input.sourceReferences[0] as { source_url: string }).source_url = "http://insecure.example.com/doc";

      await expect(buildPromotionProposal(input)).rejects.toThrow(/https/i);
      await assertMissing(path.join(root, "domains"));
    });
  });

  test("accepts a source reference whose permalink uses an uppercase HTTPS scheme (M2 case-insensitivity)", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      (input.sourceReferences[0] as { source_url: string }).source_url = "HTTPS://Example.com/Doc";

      await expect(buildPromotionProposal(input)).resolves.toBeDefined();
    });
  });

  test("rejects a source reference using an uppercase but non-HTTPS scheme", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      (input.sourceReferences[0] as { source_url: string }).source_url = "Http://insecure.example.com/doc";

      await expect(buildPromotionProposal(input)).rejects.toThrow(/https/i);
    });
  });

  test("rejects a proposed knowledge ID that collides with the current governed catalog, leaving domains/ byte-for-byte unchanged", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);

      const governedPagePath = path.join(root, "domains", DOMAIN_ID, "concepts", "escalated-case.md");
      const governedContent =
        "---\n" +
        stringifyYaml({
          type: "business-concept",
          title: "Escalated case",
          description: "Already governed.",
          knowledge_id: input.page.knowledge_id,
          owner: "owner@example.com",
          last_reviewed: "2026-07-01",
          tags: [],
          related: [],
          sources: [],
          aliases: [],
        }).trimEnd() +
        "\n---\nGoverned body.\n";
      await mkdir(path.dirname(governedPagePath), { recursive: true });
      await writeFile(governedPagePath, governedContent, "utf8");

      await expect(buildPromotionProposal(input)).rejects.toThrow(/collision/i);

      const afterContent = await readFile(governedPagePath, "utf8");
      expect(afterContent).toBe(governedContent);
    });
  });

  test("rejects re-proposing a page that already has a proposal on disk", async () => {
    await withTempRoot(async (root) => {
      const { registry, input } = await setupBaseline(root);
      await buildPromotionProposal(input);

      await expect(buildPromotionProposal(baseInput(root, registry))).rejects.toThrow(/collision/i);
    });
  });

  test("records the domain's reviewer group and page owner in the review package", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      const manifestPath = path.join(root, "domains", DOMAIN_ID, "domain.yaml");
      await mkdir(path.dirname(manifestPath), { recursive: true });
      await writeFile(
        manifestPath,
        stringifyYaml({
          id: DOMAIN_ID,
          title: "Customer Support",
          owner: "owner@example.com",
          reviewers: ["reviewer-one@example.com", "reviewer-two@example.com"],
          review_interval_days: 90,
          summary: "Customer support domain knowledge and escalation processes.",
        }),
        "utf8",
      );

      const result = await buildPromotionProposal(input);
      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;

      expect(review.reviewer_group).toEqual(["reviewer-one@example.com", "reviewer-two@example.com"]);
      expect(review.owner).toBe("owner@example.com");
    });
  });
});

describe("promotion proposal — I1 multi-source support", () => {
  async function seedSecondSource(root: string, registry: JsonlIngestRegistry): Promise<void> {
    await seedAcceptedSnapshot({ root, registry, sourceId: SRC_B, sourceVersionId: VER_B });
  }

  test("accepts multiple declared sources with one reference and one accepted snapshot each", async () => {
    await withTempRoot(async (root) => {
      const { registry, input } = await setupBaseline(root);
      await seedSecondSource(root, registry);

      input.page = basePage({ sources: [SRC_A, SRC_B] });
      input.sourceReferences = [referenceFor(SRC_A), referenceFor(SRC_B)];
      input.acceptedSnapshots = [
        { sourceId: SRC_A, sourceVersionId: VER_A },
        { sourceId: SRC_B, sourceVersionId: VER_B },
      ];

      const result = await buildPromotionProposal(input);

      expect(result.referencePaths).toHaveLength(2);
      for (const referencePath of result.referencePaths) {
        await assertExists(referencePath);
      }

      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;
      expect(review.source_reference_knowledge_ids).toEqual([SRC_A, SRC_B]);
      expect(review.source_version_ids).toEqual([VER_A, VER_B]);
    });
  });

  test("rejects when a source reference is missing for a declared source", async () => {
    await withTempRoot(async (root) => {
      const { registry, input } = await setupBaseline(root);
      await seedSecondSource(root, registry);

      input.page = basePage({ sources: [SRC_A, SRC_B] });
      input.sourceReferences = [referenceFor(SRC_A)];
      input.acceptedSnapshots = [
        { sourceId: SRC_A, sourceVersionId: VER_A },
        { sourceId: SRC_B, sourceVersionId: VER_B },
      ];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/missing/i);
    });
  });

  test("rejects when a source reference is supplied for a source not declared on the page", async () => {
    await withTempRoot(async (root) => {
      const { registry, input } = await setupBaseline(root);
      await seedSecondSource(root, registry);

      input.sourceReferences = [referenceFor(SRC_A), referenceFor(SRC_B)];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/unexpected|extra/i);
    });
  });

  test("rejects when the same source has more than one supplied source reference (duplicate)", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      input.sourceReferences = [referenceFor(SRC_A), referenceFor(SRC_A)];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/duplicate/i);
    });
  });
});

describe("promotion proposal — I2 shared reference idempotency", () => {
  test("reuses an identical existing source reference across two different pages in the same ingest and domain", async () => {
    await withTempRoot(async (root) => {
      const { registry, input: firstInput } = await setupBaseline(root);
      const firstResult = await buildPromotionProposal(firstInput);

      const secondInput = baseInput(root, registry, {
        page: basePage({
          knowledge_id: "support.process.escalation-flow",
          type: "business-process",
        }),
        section: "processes",
      });

      const secondResult = await buildPromotionProposal(secondInput);

      expect(secondResult.referencePaths).toEqual(firstResult.referencePaths);

      const referenceContent = await readFile(firstResult.referencePaths[0]!, "utf8");
      expect(referenceContent).toContain("Accepted evidence captured");

      // Both pages' own files must still exist independently.
      await assertExists(firstResult.proposedPath);
      await assertExists(secondResult.proposedPath);
    });
  });

  test("rejects a conflicting source reference that collides with an existing different reference, rolling back only the failing page", async () => {
    await withTempRoot(async (root) => {
      const { registry, input: firstInput } = await setupBaseline(root);
      const firstResult = await buildPromotionProposal(firstInput);
      const originalReferenceContent = await readFile(firstResult.referencePaths[0]!, "utf8");

      const secondInput = baseInput(root, registry, {
        page: basePage({
          knowledge_id: "support.process.escalation-flow",
          type: "business-process",
        }),
        section: "processes",
        sourceReferences: [
          referenceFor(SRC_A, { description: "A materially different description for this same source." }),
        ],
      });

      await expect(buildPromotionProposal(secondInput)).rejects.toThrow(/collision|conflict/i);

      // The shared reference must be untouched.
      const afterReferenceContent = await readFile(firstResult.referencePaths[0]!, "utf8");
      expect(afterReferenceContent).toBe(originalReferenceContent);

      // The first page's own files remain intact.
      await assertExists(firstResult.proposedPath);

      // The second page's own newly-created files must have been rolled back.
      const secondPagePath = path.join(
        path.dirname(firstResult.proposedPath),
        "..",
        "processes",
        "escalation-flow.md",
      );
      await assertMissing(path.resolve(secondPagePath));
    });
  });
});

describe("promotion proposal — I3 accepted snapshot evidence", () => {
  test("rejects when acceptedSnapshots does not cover a declared source", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      input.acceptedSnapshots = [];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/missing/i);
    });
  });

  test("rejects a well-formed but entirely unknown source/version pair (no envelope on disk)", async () => {
    await withTempRoot(async (root) => {
      const { registry } = await setupBaseline(root);
      const unknownSourceId = "source:99999999-9999-4999-8999-999999999999";
      const unknownVersionId = "source-version:88888888-8888-4888-8888-888888888888";

      const input = baseInput(root, registry, {
        page: basePage({ sources: [unknownSourceId] }),
        sourceReferences: [referenceFor(unknownSourceId)],
        acceptedSnapshots: [{ sourceId: unknownSourceId, sourceVersionId: unknownVersionId }],
      });

      await expect(buildPromotionProposal(input)).rejects.toThrow(/no accepted snapshot|not found/i);
    });
  });

  test("rejects a malformed source id that does not match the recognized identifier format", async () => {
    await withTempRoot(async (root) => {
      const { registry } = await setupBaseline(root);
      const input = baseInput(root, registry, {
        acceptedSnapshots: [{ sourceId: "source:not-a-uuid", sourceVersionId: VER_A }],
      });

      await expect(buildPromotionProposal(input)).rejects.toThrow(/source/i);
    });
  });

  test("rejects when the envelope's source_id does not match the supplied evidence", async () => {
    await withTempRoot(async (root) => {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      await seedAcceptedSnapshot({
        root,
        registry,
        sourceId: SRC_A,
        sourceVersionId: VER_A,
        envelopeOverrides: { source_id: SRC_B },
      });

      const input = baseInput(root, registry);
      await expect(buildPromotionProposal(input)).rejects.toThrow(/does not match|mismatch/i);
    });
  });

  test("rejects when the envelope's source_version_id does not match the supplied evidence", async () => {
    await withTempRoot(async (root) => {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      await seedAcceptedSnapshot({
        root,
        registry,
        sourceId: SRC_A,
        sourceVersionId: VER_A,
        envelopeOverrides: { source_version_id: VER_B },
      });

      const input = baseInput(root, registry);
      await expect(buildPromotionProposal(input)).rejects.toThrow(/does not match|mismatch/i);
    });
  });

  test("rejects when the reopened snapshot markdown no longer hashes to the envelope's recorded markdown_sha256", async () => {
    await withTempRoot(async (root) => {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      await seedAcceptedSnapshot({
        root,
        registry,
        sourceId: SRC_A,
        sourceVersionId: VER_A,
        markdown: "# Original accepted content\n\nUnmodified evidence.",
        snapshotOverrideMarkdown: "# Tampered content\n\nThis does not match the envelope hash.",
      });

      const input = baseInput(root, registry);
      await expect(buildPromotionProposal(input)).rejects.toThrow(/hash|sha256|mismatch/i);
    });
  });

  test("rejects when there is no registry history for the accepted source version", async () => {
    await withTempRoot(async (root) => {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      await seedAcceptedSnapshot({
        root,
        registry,
        sourceId: SRC_A,
        sourceVersionId: VER_A,
        skipRegistryEvent: true,
      });

      const input = baseInput(root, registry);
      await expect(buildPromotionProposal(input)).rejects.toThrow(/registry/i);
    });
  });

  // `promotion-proposed` is intentionally *not* in this ineligible list: a
  // source version already cited by one accepted proposal must still be
  // eligible for a second, different proposal that legitimately reuses
  // its accepted evidence and shared source-reference file (see the
  // "accepts" table below and the CLI-level shared-reference-reuse test
  // in ingest-cli.test.ts). Only genuinely terminal/rejected states are
  // refused here.
  const ineligibleStatuses = ["failed", "discarded", "deferred", "promoted"] as const;
  for (const ineligibleStatus of ineligibleStatuses) {
    test(`rejects when the latest registry status is ${ineligibleStatus}`, async () => {
      await withTempRoot(async (root) => {
        const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
        await seedAcceptedSnapshot({
          root,
          registry,
          sourceId: SRC_A,
          sourceVersionId: VER_A,
          registryStatus: ineligibleStatus,
        });

        const input = baseInput(root, registry);
        await expect(buildPromotionProposal(input)).rejects.toThrow(/not eligible|eligible for/i);
      });
    });
  }

  const eligibleStatuses = ["needs-review", "already-ingested", "converted", "promotion-proposed"] as const;
  for (const eligibleStatus of eligibleStatuses) {
    test(`accepts when the latest registry status is ${eligibleStatus}`, async () => {
      await withTempRoot(async (root) => {
        const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
        await seedAcceptedSnapshot({
          root,
          registry,
          sourceId: SRC_A,
          sourceVersionId: VER_A,
          registryStatus: eligibleStatus,
        });

        const input = baseInput(root, registry);
        await expect(buildPromotionProposal(input)).resolves.toBeDefined();
      });
    });
  }


  test("does not trust a caller-supplied boolean flag in place of real verification", async () => {
    await withTempRoot(async (root) => {
      const registry = await JsonlIngestRegistry.open(path.join(root, "registry.jsonl"));
      await seedAcceptedSnapshot({
        root,
        registry,
        sourceId: SRC_A,
        sourceVersionId: VER_A,
        skipRegistryEvent: true,
      });

      const input = baseInput(root, registry);
      // Even if a caller tried to smuggle in a "trust me" flag, the input
      // shape has no such field: PromotionProposalInput only accepts
      // acceptedSnapshots (sourceId/sourceVersionId), never a boolean.
      await expect(buildPromotionProposal(input)).rejects.toThrow(/registry/i);
    });
  });
});

describe("promotion proposal — I4 unsafe content scanning", () => {
  const UNSAFE = "password: verysecretvalue1";
  /** A syntactically valid HTTPS URL that also embeds a secret the scanner detects, for URL-shaped fields. */
  const UNSAFE_URL = "https://example.com/docs?client_secret=verysecretvalue1extra";

  const cases: Array<{ label: string; context: string; mutate: (input: PromotionProposalInput) => void }> = [
    {
      label: "page.title",
      context: "page.title",
      mutate: (input) => {
        (input.page as { title: string }).title = UNSAFE;
      },
    },
    {
      label: "page.description",
      context: "page.description",
      mutate: (input) => {
        (input.page as { description: string }).description = UNSAFE;
      },
    },
    {
      label: "page.owner",
      context: "page.owner",
      mutate: (input) => {
        (input.page as { owner: string }).owner = UNSAFE;
      },
    },
    {
      label: "page.aliases",
      context: "page.aliases[0]",
      mutate: (input) => {
        (input.page as { aliases: string[] }).aliases = [UNSAFE];
      },
    },
    {
      label: "page.tags",
      context: "page.tags[0]",
      mutate: (input) => {
        (input.page as { tags: string[] }).tags = [UNSAFE];
      },
    },
    {
      label: "page.resource (when present)",
      context: "page.resource",
      mutate: (input) => {
        (input.page as { resource?: string }).resource = UNSAFE_URL;
      },
    },
    {
      label: "body",
      context: "body",
      mutate: (input) => {
        input.body = `# Heading\n\n${UNSAFE}`;
      },
    },
    {
      label: "sourceReferences[].title",
      context: "sourceReferences[0].title",
      mutate: (input) => {
        (input.sourceReferences[0] as { title: string }).title = UNSAFE;
      },
    },
    {
      label: "sourceReferences[].description",
      context: "sourceReferences[0].description",
      mutate: (input) => {
        (input.sourceReferences[0] as { description: string }).description = UNSAFE;
      },
    },
    {
      label: "sourceReferences[].owner",
      context: "sourceReferences[0].owner",
      mutate: (input) => {
        (input.sourceReferences[0] as { owner: string }).owner = UNSAFE;
      },
    },
    {
      label: "sourceReferences[].classification",
      context: "sourceReferences[0].classification",
      mutate: (input) => {
        (input.sourceReferences[0] as { classification: string }).classification = UNSAFE;
      },
    },
    {
      label: "sourceReferences[].aliases",
      context: "sourceReferences[0].aliases[0]",
      mutate: (input) => {
        (input.sourceReferences[0] as { aliases: string[] }).aliases = [UNSAFE];
      },
    },
    {
      label: "sourceReferences[].tags",
      context: "sourceReferences[0].tags[0]",
      mutate: (input) => {
        (input.sourceReferences[0] as { tags: string[] }).tags = [UNSAFE];
      },
    },
    {
      label: "sourceReferences[].source_url",
      context: "sourceReferences[0].source_url",
      mutate: (input) => {
        (input.sourceReferences[0] as { source_url: string }).source_url = UNSAFE_URL;
      },
    },
    {
      label: "evidence.warnings",
      context: "evidence.warnings[0]",
      mutate: (input) => {
        input.evidence = baseEvidence({ warnings: [UNSAFE] });
      },
    },
    {
      label: "evidence.uncertainties",
      context: "evidence.uncertainties[0]",
      mutate: (input) => {
        input.evidence = baseEvidence({ uncertainties: [UNSAFE] });
      },
    },
    {
      label: "evidence.duplicateDecisions[].evidence",
      context: "evidence.duplicateDecisions[0].evidence[0]",
      mutate: (input) => {
        input.evidence = baseEvidence({
          duplicateDecisions: [
            {
              sourceId: SRC_A,
              kind: "possible-duplicate",
              evidence: [UNSAFE],
              simHashDistance: 4,
              humanClassification: null,
            },
          ],
        });
      },
    },
  ];

  for (const { label, context, mutate } of cases) {
    test(`rejects unsafe content in ${label}, with issue context pointing at the field`, async () => {
      await withTempRoot(async (root) => {
        const { input } = await setupBaseline(root);
        mutate(input);

        await expect(buildPromotionProposal(input)).rejects.toThrow(/unsafe/i);
        await expect(buildPromotionProposal(input)).rejects.toThrow(new RegExp(escapeRegExp(context)));
        await assertMissing(path.join(root, "domains"));
      });
    });
  }

  test("still enforces HTTPS scheme validation on source_url independently of unsafe-content scanning", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      (input.sourceReferences[0] as { source_url: string }).source_url = "http://insecure.example.com/doc";

      // The scheme check must still fire first/independently, not be
      // subsumed or bypassed by the newly added source_url content scan.
      await expect(buildPromotionProposal(input)).rejects.toThrow(/https/i);
      await assertMissing(path.join(root, "domains"));
    });
  });
});

describe("promotion proposal — M1 failure-safe rollback", () => {
  function failingWriteFileIo(markerSubstring: string): Partial<PromotionProposalIO> {
    return {
      async writeFile(destinationPath, data, encoding) {
        if (destinationPath.includes(markerSubstring)) {
          throw new Error("Injected write failure for rollback test");
        }
        await writeFile(destinationPath, data, encoding);
      },
    };
  }

  test("rolls back all newly created files from this call when a later write fails", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);

      await expect(buildPromotionProposal(input, failingWriteFileIo(".review.json"))).rejects.toThrow(
        /injected write failure/i,
      );

      const proposedPagesRoot = path.join(
        root,
        "ingest",
        "batches",
        idSuffix(INGEST_ID),
        "promotion",
        "proposed-pages",
        "domains",
        DOMAIN_ID,
      );
      await assertMissing(path.join(proposedPagesRoot, "concepts", "escalated-case.md"));
      await assertMissing(path.join(proposedPagesRoot, "references", `${idSuffix(SRC_A)}.md`));
      await assertMissing(path.join(root, "domains"));
    });
  });

  test("never deletes a reused shared reference when a different page's own write fails", async () => {
    await withTempRoot(async (root) => {
      const { registry, input: firstInput } = await setupBaseline(root);
      const firstResult = await buildPromotionProposal(firstInput);
      const originalReferenceContent = await readFile(firstResult.referencePaths[0]!, "utf8");

      const secondInput = baseInput(root, registry, {
        page: basePage({
          knowledge_id: "support.process.escalation-flow",
          type: "business-process",
        }),
        section: "processes",
      });

      await expect(
        buildPromotionProposal(secondInput, failingWriteFileIo(".review.json")),
      ).rejects.toThrow(/injected write failure/i);

      // The shared reference (written by the first, successful call) must survive untouched.
      await assertExists(firstResult.referencePaths[0]!);
      expect(await readFile(firstResult.referencePaths[0]!, "utf8")).toBe(originalReferenceContent);

      // The first page's own files remain intact.
      await assertExists(firstResult.proposedPath);

      // The second page's own newly-created page markdown must be rolled back.
      const secondPagePath = path.join(
        path.dirname(firstResult.proposedPath),
        "..",
        "processes",
        "escalation-flow.md",
      );
      await assertMissing(path.resolve(secondPagePath));
    });
  });
});

describe("promotion proposal — atomic-write temp file cleanup", () => {
  function failingRenameIo(markerSubstring: string): Partial<PromotionProposalIO> {
    return {
      async rename(oldPath, newPath) {
        if (newPath.includes(markerSubstring)) {
          throw new Error("Injected rename failure for temp-file cleanup test");
        }
        await rename(oldPath, newPath);
      },
    };
  }

  function failingReopenReadFileIo(markerSubstring: string): Partial<PromotionProposalIO> {
    return {
      async readFile(sourcePath, encoding) {
        if (sourcePath.includes(markerSubstring)) {
          // Simulate a corrupted/mismatched reopen: return content that will
          // never equal what was just written, forcing the post-rename
          // verify check inside writeAtomicallyAndVerify to throw.
          return "corrupted content that will never match";
        }
        return readFile(sourcePath, encoding);
      },
    };
  }

  test("removes the temp file when rename fails, without touching an existing/reused shared reference", async () => {
    await withTempRoot(async (root) => {
      const { registry, input: firstInput } = await setupBaseline(root);
      const firstResult = await buildPromotionProposal(firstInput);
      const originalReferenceContent = await readFile(firstResult.referencePaths[0]!, "utf8");

      const secondInput = baseInput(root, registry, {
        page: basePage({
          knowledge_id: "support.process.escalation-flow",
          type: "business-process",
        }),
        section: "processes",
      });

      await expect(
        buildPromotionProposal(secondInput, failingRenameIo("escalation-flow.md")),
      ).rejects.toThrow(/injected rename failure/i);

      const sectionDir = path.resolve(path.dirname(firstResult.proposedPath), "..", "processes");
      let entries: string[] = [];
      try {
        entries = await readdir(sectionDir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
      expect(entries.some((entry) => entry.endsWith(".tmp"))).toBe(false);
      expect(entries.some((entry) => entry === "escalation-flow.md")).toBe(false);

      // The shared reference from the first, successful call must be untouched.
      await assertExists(firstResult.referencePaths[0]!);
      expect(await readFile(firstResult.referencePaths[0]!, "utf8")).toBe(originalReferenceContent);
      await assertMissing(path.join(root, "domains"));
    });
  });

  test("removes the temp file when the post-rename reopen/verify check fails", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);

      await expect(
        buildPromotionProposal(input, failingReopenReadFileIo("escalated-case.md")),
      ).rejects.toThrow(/does not match/i);

      const proposedPagesRoot = path.join(
        root,
        "ingest",
        "batches",
        idSuffix(INGEST_ID),
        "promotion",
        "proposed-pages",
        "domains",
        DOMAIN_ID,
      );
      const sectionDir = path.join(proposedPagesRoot, "concepts");
      let entries: string[] = [];
      try {
        entries = await readdir(sectionDir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
      expect(entries.some((entry) => entry.endsWith(".tmp"))).toBe(false);
      await assertMissing(path.join(root, "domains"));
    });
  });
});

describe("promotion proposal — M3 uncertainties", () => {
  test("persists non-empty uncertainties into the review document rather than a hardcoded empty list", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      input.evidence = baseEvidence({ uncertainties: ["The provider's timestamp precision is unclear."] });

      const result = await buildPromotionProposal(input);
      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;

      expect(review.uncertainties).toEqual(["The provider's timestamp precision is unclear."]);
    });
  });
});

describe("promotion proposal — M5 duplicate_decisions on-disk shape", () => {
  test("persists duplicate decisions using the documented snake_case on-disk DTO, preserving full evidence", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      input.evidence = baseEvidence({
        duplicateDecisions: [
          {
            sourceId: SRC_A,
            kind: "possible-duplicate",
            evidence: ["Fingerprint distance below threshold.", "Same canonical locator."],
            simHashDistance: 3,
            humanClassification: null,
          },
        ],
      });

      const result = await buildPromotionProposal(input);
      const raw = JSON.parse(await readFile(result.reviewPath, "utf8")) as Record<string, unknown>;
      const decisions = raw.duplicate_decisions as Array<Record<string, unknown>>;

      expect(decisions).toHaveLength(1);
      expect(decisions[0]).toEqual({
        source_id: SRC_A,
        kind: "possible-duplicate",
        evidence: ["Fingerprint distance below threshold.", "Same canonical locator."],
        sim_hash_distance: 3,
        human_classification: null,
      });
    });
  });

  test("round-trips duplicate decisions through validatePromotionProposal using the on-disk schema", async () => {
    await withTempRoot(async (root) => {
      const { input } = await setupBaseline(root);
      input.evidence = baseEvidence({
        duplicateDecisions: [
          {
            sourceId: SRC_A,
            kind: "possible-duplicate",
            evidence: ["Benign evidence text."],
            simHashDistance: 2,
            humanClassification: null,
          },
        ],
      });

      const result = await buildPromotionProposal(input);
      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;

      const unreviewed = validatePromotionProposal(review);
      expect(unreviewed.valid).toBe(false);
      expect(unreviewed.issues.some((issue) => /duplicate/i.test(issue))).toBe(true);

      const reviewedReview: PromotionReviewDocument = {
        ...review,
        duplicate_decisions: review.duplicate_decisions.map((decision) => ({
          ...decision,
          human_classification: "distinct",
        })),
      };
      const reviewed = validatePromotionProposal(reviewedReview);
      expect(reviewed.issues.some((issue) => /duplicate/i.test(issue))).toBe(false);
    });
  });
});

describe("promotion proposal — M6 symlink-safe path resolution", () => {
  test.skipIf(!canCreateSymlinks)(
    "rejects a proposal whose path escapes the managed root through an intermediate symlink",
    async () => {
      await withTempRoot(async (root) => {
        const { input } = await setupBaseline(root);

        const outside = await mkdtemp(path.join(os.tmpdir(), "ingest-promotion-outside-"));
        try {
          await symlink(outside, path.join(root, "ingest", "batches"), "junction");

          await expect(buildPromotionProposal(input)).rejects.toThrow(/symlink/i);
          await assertMissing(path.join(root, "domains"));
        } finally {
          await rm(outside, { recursive: true, force: true });
        }
      });
    },
  );
});

describe("validatePromotionProposal", () => {
  function baseReview(overrides: Partial<PromotionReviewDocument> = {}): PromotionReviewDocument {
    return {
      schema_version: "1.0",
      ingest_id: INGEST_ID,
      domain_id: DOMAIN_ID,
      section: "concepts",
      knowledge_id: "support.concept.escalated-case",
      source_reference_knowledge_ids: [SRC_A],
      source_version_ids: [VER_A],
      duplicate_decisions: [],
      provider_status: "verified",
      warnings: [],
      uncertainties: [],
      owner: "owner@example.com",
      reviewer_group: ["reviewer@example.com"],
      proposed_at: "2026-07-27T00:00:00.000Z",
      ...overrides,
    };
  }

  test("is valid when every check passes", () => {
    const result = validatePromotionProposal(baseReview());
    expect(result).toEqual({ valid: true, issues: [] });
  });

  test("flags a missing reviewer group", () => {
    const result = validatePromotionProposal(baseReview({ reviewer_group: [] }));
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /reviewer/i.test(issue))).toBe(true);
  });

  test("flags missing source-version evidence", () => {
    const result = validatePromotionProposal(baseReview({ source_version_ids: [] }));
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /evidence/i.test(issue))).toBe(true);
  });

  test("flags an unreviewed duplicate candidate using the snake_case on-disk shape", () => {
    const result = validatePromotionProposal(
      baseReview({
        duplicate_decisions: [
          {
            source_id: SRC_A,
            kind: "possible-duplicate",
            evidence: ["evidence"],
            sim_hash_distance: 1,
            human_classification: null,
          },
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /duplicate/i.test(issue))).toBe(true);
  });

  test("flags an unverified provider status with no surfaced warnings", () => {
    const result = validatePromotionProposal(baseReview({ provider_status: "provider_changed", warnings: [] }));
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /provider/i.test(issue))).toBe(true);
  });
});

describe("buildIngestReport", () => {
  function baseReportInput(): IngestReportInput {
    return {
      ingestId: INGEST_ID,
      sources: [
        {
          sourceId: SRC_A,
          sourceVersionId: VER_A,
          finalStatus: "promoted",
          format: "application/pdf",
          inputBytes: 4096,
          markdownBytes: 512,
          warnings: ["Provider content changed after conversion."],
          uncertainties: [],
          truncations: [],
          skippedElements: [],
          stagedCleanup: { removed: true },
        },
        {
          sourceId: "source:55555555-5555-4555-8555-555555555555",
          sourceVersionId: "source-version:66666666-6666-4666-8666-666666666666",
          finalStatus: "needs-review",
          format: "image/png",
          inputBytes: 2048,
          markdownBytes: null,
          warnings: [],
          uncertainties: ["Unable to read a partially obscured label."],
          truncations: [],
          skippedElements: [],
          stagedCleanup: null,
        },
      ],
      duplicateCandidates: [],
      providerCalls: { attempted: 2, failures: [] },
      proposedDomainIds: ["customer-support"],
      proposedKnowledgeIds: ["support.concept.escalated-case"],
      elapsedMs: 1234,
      peakRssBytes: 987654321,
    };
  }

  test("aggregates counts, bytes, and proposed IDs honestly", () => {
    const report = buildIngestReport(baseReportInput());

    expect(report.countsByStatus).toEqual({ promoted: 1, "needs-review": 1 });
    expect(report.countsByFormat).toEqual({ "application/pdf": 1, "image/png": 1 });
    expect(report.totalInputBytes).toBe(6144);
    expect(report.totalMarkdownBytes).toBe(512);
    expect(report.proposedDomainIds).toEqual(["customer-support"]);
    expect(report.proposedKnowledgeIds).toEqual(["support.concept.escalated-case"]);
    expect(report.uncertainties).toEqual(["Unable to read a partially obscured label."]);
  });

  test("is never complete while any source still has further legal transitions", () => {
    const report = buildIngestReport(baseReportInput());
    expect(report.complete).toBe(false);
  });

  test("is complete only once every source has reached a true terminal state", () => {
    const input = baseReportInput();
    input.sources[1] = { ...input.sources[1]!, finalStatus: "discarded" };

    const report = buildIngestReport(input);
    expect(report.complete).toBe(true);
  });

  test("is not complete for a batch with zero sources (M4: empty batch must not report complete)", () => {
    const input = baseReportInput();
    input.sources = [];

    const report = buildIngestReport(input);
    expect(report.complete).toBe(false);
  });
});
