import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { IngestBatchCoordinator } from "../src/ingest/batch.js";
import { finalizeConversionSubmission } from "../src/ingest/conversion.js";
import { analyzeDuplicates, type DuplicateFingerprint } from "../src/ingest/duplicates.js";
import { buildPromotionProposal, idSuffix } from "../src/ingest/promotion.js";
import type {
  AcceptedSnapshotEvidence,
  BusinessPageFrontmatter,
  PromotionEvidence,
  SourceReferenceFrontmatter,
} from "../src/ingest/promotion.js";
import { JsonlIngestRegistry } from "../src/ingest/registry.js";
import { buildCatalog } from "../src/catalog.js";
import { loadBundle } from "../src/loader.js";
import { writeProjections } from "../src/projections.js";
import { LocalKnowledgeSource } from "../src/source.js";
import { validateBundle } from "../src/validator.js";

// Minimal PNG: 8-byte magic header + zeros — LocalIngestProvider only checks the signature
const MINIMAL_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

const FIXED_DATE = new Date("2026-07-28T00:00:00Z");

// Converted Markdown for the text-based policy source
const CONVERTED_POLICY_MD = `# Governed ingest boundary policy

## Overview

Ingest boundaries enforce that converted evidence stays in the ingest
staging area until a human explicitly promotes it to the governed domain.

No pipeline step writes directly into domains/. Every write lands under
ingest/batches/ and requires a manual promotion step to become authoritative.

## Enforcement rules

- Proposals live under ingest/batches/<id>/promotion/.
- A human reviewer must copy promoted pages into domains/ explicitly.
- Near-duplicate detection is advisory: it never blocks or merges content.
`;

// Converted Markdown for the PNG flow diagram source (must include ## Visible text and ## Narrative)
const CONVERTED_FLOW_MD = `# Ingest boundary flow

## Visible text

- Stage
- Propose
- Promote

## Narrative

The diagram shows content flowing from the staging area through a proposal
step and finally to a manual promotion into the governed domain catalog.

## Nodes

- Stage
- Propose
- Promote
`;

/**
 * Flip the lowest `bitsToFlip` bits of a `simhash64:v1:` string.
 * The returned simhash is at exactly `bitsToFlip` Hamming distance from the input.
 */
function flipSimHashBits(simHash: string, bitsToFlip: number): string {
  const prefix = "simhash64:v1:";
  const hex = simHash.slice(prefix.length);
  const bits = BigInt(`0x${hex}`);
  const mask = (1n << BigInt(bitsToFlip)) - 1n;
  return `${prefix}${(bits ^ mask).toString(16).padStart(16, "0")}`;
}

describe("ingest-e2e", () => {
  test("full governed boundary lifecycle", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-e2e-"));
    try {
      // ── Step 0: establish governed baseline BEFORE any ingest ─────────────────
      // Create a stable anchor domain so loadBundle finds at least one domain.
      // Every governed domain/page contract requirement is satisfied here --
      // all five section directories present, all six required overview
      // headings, and two-to-five Guided Investigation Paths list items --
      // so validateBundle (not just loadBundle) reports zero errors for it.
      const anchorDir = path.join(root, "domains", "e2e-anchor");
      await mkdir(path.join(anchorDir, "concepts"), { recursive: true });
      await mkdir(path.join(anchorDir, "processes"), { recursive: true });
      await mkdir(path.join(anchorDir, "rules"), { recursive: true });
      await mkdir(path.join(anchorDir, "events"), { recursive: true });
      await mkdir(path.join(anchorDir, "references"), { recursive: true });
      await writeFile(path.join(anchorDir, "processes", ".keep"), "", "utf8");
      await writeFile(path.join(anchorDir, "rules", ".keep"), "", "utf8");
      await writeFile(path.join(anchorDir, "events", ".keep"), "", "utf8");
      await writeFile(path.join(anchorDir, "references", ".keep"), "", "utf8");

      await writeFile(
        path.join(anchorDir, "domain.yaml"),
        [
          "id: e2e-anchor",
          "title: E2E Anchor",
          "owner: owner@example.com",
          "reviewers:",
          "  - anchor-reviewer-one@example.com",
          "  - anchor-reviewer-two@example.com",
          "review_interval_days: 90",
          "summary: Stable reference domain for end-to-end baseline snapshot comparison.",
          "synonyms:",
          "  - anchor",
        ].join("\n"),
        "utf8",
      );
      await writeFile(
        path.join(anchorDir, "index.md"),
        [
          "# Business Overview",
          "",
          "A stable reference domain that provides the governed baseline for the ingest boundary lifecycle test.",
          "",
          "## Guided Investigation Paths",
          "",
          "- Start with the anchor concept to understand the baseline state.",
          "- Review the anchor domain structure to confirm the governed baseline stays stable across the test.",
          "",
          "## Key Concepts",
          "",
          "- [Anchor concept](concepts/anchor.md)",
          "",
          "## Business Processes",
          "",
          "No business processes are captured for this baseline reference domain.",
          "",
          "## Business Rules / Caveats",
          "",
          "No business rules are captured for this baseline reference domain.",
          "",
          "## Key Business Events",
          "",
          "No business events are captured for this baseline reference domain.",
          "",
          "## References",
          "",
          "No source references are captured for this baseline reference domain.",
        ].join("\n"),
        "utf8",
      );
      await writeFile(
        path.join(anchorDir, "concepts", "anchor.md"),
        [
          "---",
          "type: business-concept",
          "title: Anchor concept",
          "description: A stable reference concept for end-to-end baseline snapshot testing.",
          "knowledge_id: e2e.concept.anchor",
          "owner: owner@example.com",
          "last_reviewed: 2026-07-28",
          "tags: [anchor]",
          "related: []",
          "sources: []",
          "aliases: []",
          "---",
          "# Anchor concept",
          "",
          "This concept exists to provide a stable baseline for ingest boundary lifecycle tests.",
        ].join("\n"),
        "utf8",
      );

      // Load bundle and build the deterministic baseline catalog snapshot,
      // then run the full governed validator (not merely the loader) against
      // it -- the baseline must be genuinely, fully governed-valid before any
      // ingest activity begins.
      const anchorBundle = await loadBundle(new LocalKnowledgeSource(root));
      expect(anchorBundle.issues.filter((i) => i.severity === "error")).toHaveLength(0);
      expect(anchorBundle.domains).toHaveLength(1);
      const baselineCatalog = buildCatalog(anchorBundle, FIXED_DATE);
      expect(baselineCatalog.domains).toHaveLength(1);
      const baselineDomainsJson = JSON.stringify(baselineCatalog.domains);
      const baselineValidatorIssues = validateBundle(anchorBundle, baselineCatalog);
      expect(baselineValidatorIssues.filter((issue) => issue.severity === "error")).toHaveLength(0);

      // ── Steps 1–2: open registry, create coordinator, write source files ──────
      const registry = await JsonlIngestRegistry.open(path.join(root, "ingest", "registry.jsonl"));
      const coordinator = IngestBatchCoordinator.localOnly(root, registry);

      const policyPath = path.join(root, "policy.md");
      const flowPath = path.join(root, "flow.png");
      await writeFile(policyPath, "# Ingest boundary policy source\n\nThis document governs ingest boundary enforcement.\n", "utf8");
      await writeFile(flowPath, MINIMAL_PNG);

      const ingestId = `ingest:${randomUUID()}`;
      const prepared = await coordinator.prepare({
        schema_version: "1.0",
        ingest_id: ingestId,
        created_at: new Date().toISOString(),
        sources: [
          { locator: { kind: "local", path: policyPath } },
          { locator: { kind: "local", path: flowPath } },
        ],
      });

      expect(prepared.requests).toHaveLength(2);
      expect(prepared.failures).toHaveLength(0);

      const mdRequest = prepared.requests.find((r) => r.requestedFormat === "text/markdown")!;
      const pngRequest = prepared.requests.find((r) => r.requestedFormat === "image/png")!;
      expect(mdRequest).toBeDefined();
      expect(pngRequest).toBeDefined();

      // ── Step 3: mark both sources converting ──────────────────────────────────
      await coordinator.markConverting({
        sourceId: mdRequest.sourceId,
        sourceVersionId: mdRequest.sourceVersionId,
        ingestId: mdRequest.ingestId,
        fromStatus: "fingerprinted",
      });
      await coordinator.markConverting({
        sourceId: pngRequest.sourceId,
        sourceVersionId: pngRequest.sourceVersionId,
        ingestId: pngRequest.ingestId,
        fromStatus: "fingerprinted",
      });

      // ── Step 4: finalize MD conversion ────────────────────────────────────────
      const mdResult = await finalizeConversionSubmission({
        root,
        coordinator,
        request: mdRequest,
        markdown: CONVERTED_POLICY_MD,
        provider: {
          kind: "local",
          originalLocator: policyPath,
          canonicalLocator: policyPath,
          providerItemId: null,
          repository: null,
          refOrCommit: null,
          gitObjectId: null,
          etag: null,
          lastModified: null,
        },
        source: {
          title: "policy.md",
          mimeType: "text/markdown",
          extension: ".md",
          byteSize: Buffer.byteLength(CONVERTED_POLICY_MD, "utf8"),
          sourceDate: null,
          retrievedAt: new Date().toISOString(),
          rawSha256: "a".repeat(64),
        },
        submission: {
          source_id: mdRequest.sourceId,
          source_version_id: mdRequest.sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: "converted-policy.md",
          summary: "A governed ingest boundary policy converted from a Markdown source document.",
          warnings: [],
          uncertainties: [],
          image_analysis: null,
        },
        conversionReport: { sourceVersionIds: [mdRequest.sourceVersionId] },
      });
      expect(mdResult.event.to_status).toBe("converted");

      // ── Step 5: finalize PNG conversion ───────────────────────────────────────
      const pngResult = await finalizeConversionSubmission({
        root,
        coordinator,
        request: pngRequest,
        markdown: CONVERTED_FLOW_MD,
        provider: {
          kind: "local",
          originalLocator: flowPath,
          canonicalLocator: flowPath,
          providerItemId: null,
          repository: null,
          refOrCommit: null,
          gitObjectId: null,
          etag: null,
          lastModified: null,
        },
        source: {
          title: "flow.png",
          mimeType: "image/png",
          extension: ".png",
          byteSize: MINIMAL_PNG.length,
          sourceDate: null,
          retrievedAt: new Date().toISOString(),
          rawSha256: "b".repeat(64),
        },
        submission: {
          source_id: pngRequest.sourceId,
          source_version_id: pngRequest.sourceVersionId,
          copilot_product: "github-copilot",
          session_id: null,
          markdown_path: "converted-flow.md",
          summary: "A flow diagram illustrating the ingest boundary stages: stage, propose, promote.",
          warnings: [],
          uncertainties: [
            "Exact connection paths between stage nodes were not legible in the source image.",
          ],
          image_analysis: {
            visible_text: ["Stage", "Propose", "Promote"],
            nodes: ["Stage", "Propose", "Promote"],
            connections: [],
            groups: [],
          },
        },
        conversionReport: { sourceVersionIds: [pngRequest.sourceVersionId] },
      });
      expect(pngResult.event.to_status).toBe("converted");

      // ── Step 6: detect advisory near-duplicate (possible-duplicate) ───────────
      // The candidate has a different rawSha256, canonicalLocator, AND
      // normalizedTextSha256 — so all three deterministic tiers
      // (already-ingested, new-version, format-variant) are skipped.
      // Its SimHash is exactly FLIP_BITS Hamming distance away, which is
      // within the advisory threshold → kind === "possible-duplicate".
      const mdFingerprint: DuplicateFingerprint = {
        sourceId: mdRequest.sourceId,
        canonicalLocator: policyPath,
        rawSha256: mdResult.envelope.source.raw_sha256,
        normalizedTextSha256: mdResult.envelope.conversion.normalized_text_sha256,
        simHash: mdResult.envelope.conversion.near_duplicate_fingerprint,
      };

      const FLIP_BITS = 5; // Hamming distance: 5 ≤ threshold of 10
      const nearDupFingerprint: DuplicateFingerprint = {
        sourceId: `source:${randomUUID()}`,
        canonicalLocator: "/legacy/archive/different-policy-source.txt", // different → skips new-version
        rawSha256: "c".repeat(64), // different → skips already-ingested
        normalizedTextSha256: "d".repeat(64), // different → skips format-variant
        simHash: flipSimHashBits(mdResult.envelope.conversion.near_duplicate_fingerprint, FLIP_BITS),
      };

      const SIM_HASH_THRESHOLD = 10;
      const duplicates = analyzeDuplicates(mdFingerprint, [nearDupFingerprint], SIM_HASH_THRESHOLD);
      expect(duplicates).toHaveLength(1);
      expect(duplicates[0]!.kind).toBe("possible-duplicate");
      expect(duplicates[0]!.simHashDistance).not.toBeNull();
      expect(duplicates[0]!.simHashDistance).toBeLessThanOrEqual(SIM_HASH_THRESHOLD);
      expect(duplicates[0]!.simHashDistance).toBe(FLIP_BITS);

      // ── Step 7: build promotion proposal for the MD source ────────────────────
      const domainId = "e2e-boundary";
      const pageKnowledgeId = "e2e.concept.ingest-boundary";

      const page: BusinessPageFrontmatter = {
        type: "business-concept",
        title: "Ingest boundary",
        description: "Defines the isolation boundary between ingest staging and governed domain content.",
        knowledge_id: pageKnowledgeId,
        owner: "owner@example.com",
        last_reviewed: "2026-07-27",
        tags: ["ingest", "governance"],
        related: [],
        sources: [mdRequest.sourceId],
        aliases: [],
      };

      const sourceReference: SourceReferenceFrontmatter = {
        type: "source-reference",
        title: "Governed ingest boundary policy",
        description: "Approved source document for ingest boundary enforcement rules.",
        knowledge_id: mdRequest.sourceId,
        owner: "owner@example.com",
        last_reviewed: "2026-07-27",
        tags: ["ingest", "policy"],
        related: [],
        sources: [],
        aliases: [],
        source_url: "https://example.com/e2e-boundary/ingest-policy",
        captured_on: "2026-07-27",
        classification: "Microsoft Confidential",
      };

      const evidence: PromotionEvidence = {
        providerStatus: "verified",
        warnings: [],
        uncertainties: [],
        duplicateDecisions: duplicates,
      };

      const acceptedSnapshots: AcceptedSnapshotEvidence[] = [
        { sourceId: mdRequest.sourceId, sourceVersionId: mdRequest.sourceVersionId },
      ];

      const proposal = await buildPromotionProposal({
        repositoryRoot: root,
        ingestId,
        domainId,
        section: "concepts",
        page,
        body: "# Ingest boundary\n\nStaged content never writes into `domains/`. A human reviewer must explicitly promote it.",
        evidence,
        sourceReferences: [sourceReference],
        acceptedSnapshots,
        registry,
      });

      await coordinator.markPromotionProposed({
        sourceId: mdRequest.sourceId,
        sourceVersionId: mdRequest.sourceVersionId,
        ingestId,
        fromStatus: "converted",
      });

      // ── Step 8: assert isolation — proposal lives under ingest/, not domains/ ──
      const proposalContent = await readFile(proposal.proposedPath, "utf8");
      expect(proposalContent).toContain(pageKnowledgeId);
      expect(proposal.proposedPath).toContain(path.join("ingest", "batches"));

      const referenceContent = await readFile(proposal.referencePaths[0]!, "utf8");
      expect(referenceContent).toContain(mdRequest.sourceId);

      const reviewContent = await readFile(proposal.reviewPath, "utf8");
      const reviewDoc = JSON.parse(reviewContent) as { domain_id: string; section: string };
      expect(reviewDoc.domain_id).toBe(domainId);
      expect(reviewDoc.section).toBe("concepts");

      // ── Step 9: governed snapshot must be byte-identical after proposal ───────
      // Ingest writes stay under ingest/; domains/ contains only the anchor domain.
      const postProposalBundle = await loadBundle(new LocalKnowledgeSource(root));
      expect(postProposalBundle.issues.filter((i) => i.severity === "error")).toHaveLength(0);
      expect(postProposalBundle.domains).toHaveLength(1);
      const postProposalCatalog = buildCatalog(postProposalBundle, FIXED_DATE);
      expect(JSON.stringify(postProposalCatalog.domains)).toBe(baselineDomainsJson);
      const postProposalValidatorIssues = validateBundle(postProposalBundle, postProposalCatalog);
      expect(postProposalValidatorIssues.filter((issue) => issue.severity === "error")).toHaveLength(0);

      // ── Step 10: manually copy proposed pages to domains/ ────────────────────
      // Simulates the human promotion step; no production pipeline writes here.
      const conceptSuffix = idSuffix(pageKnowledgeId);
      const refSuffix = idSuffix(mdRequest.sourceId);

      const domainDir = path.join(root, "domains", domainId);
      await mkdir(path.join(domainDir, "concepts"), { recursive: true });
      await mkdir(path.join(domainDir, "references"), { recursive: true });
      await mkdir(path.join(domainDir, "processes"), { recursive: true });
      await mkdir(path.join(domainDir, "rules"), { recursive: true });
      await mkdir(path.join(domainDir, "events"), { recursive: true });

      await writeFile(
        path.join(domainDir, "domain.yaml"),
        [
          `id: ${domainId}`,
          `title: E2E Boundary`,
          `owner: owner@example.com`,
          `reviewers:`,
          `  - reviewer-one@example.com`,
          `  - reviewer-two@example.com`,
          `review_interval_days: 90`,
          `summary: Domain used for end-to-end boundary lifecycle test validation.`,
          `synonyms:`,
          `  - boundary`,
        ].join("\n"),
        "utf8",
      );
      await writeFile(
        path.join(domainDir, "index.md"),
        [
          `# Business Overview`,
          ``,
          `Domain for validating the ingest boundary lifecycle end to end.`,
          ``,
          `## Guided Investigation Paths`,
          ``,
          `- Start with Ingest boundary to understand the isolation contract.`,
          `- Follow the staging path to trace promoted content back to its source.`,
          ``,
          `## Key Concepts`,
          ``,
          `- [Ingest boundary](concepts/${conceptSuffix}.md)`,
          ``,
          `## Business Processes`,
          ``,
          `No business processes are captured for this domain yet.`,
          ``,
          `## Business Rules / Caveats`,
          ``,
          `No business rules are captured for this domain yet.`,
          ``,
          `## Key Business Events`,
          ``,
          `No business events are captured for this domain yet.`,
          ``,
          `## References`,
          ``,
          `- [Governed ingest boundary policy](references/${refSuffix}.md)`,
        ].join("\n"),
        "utf8",
      );

      // Copy the proposed concept page as-is from the proposal output
      await writeFile(path.join(domainDir, "concepts", `${conceptSuffix}.md`), proposalContent, "utf8");

      // Copy the proposed reference page as-is from the proposal output
      await writeFile(path.join(domainDir, "references", `${refSuffix}.md`), referenceContent, "utf8");

      // Empty-section placeholder files (loader treats unrecognized files as errors)
      await writeFile(path.join(domainDir, "processes", ".keep"), "", "utf8");
      await writeFile(path.join(domainDir, "rules", ".keep"), "", "utf8");
      await writeFile(path.join(domainDir, "events", ".keep"), "", "utf8");

      // ── Step 11: reload bundle post-promotion → 2 domains ────────────────────
      const finalBundle = await loadBundle(new LocalKnowledgeSource(root));
      expect(finalBundle.issues.filter((i) => i.severity === "error")).toHaveLength(0);
      expect(finalBundle.domains).toHaveLength(2);

      // ── Step 12: build final catalog — asserts provenance and catalog grows ───
      const finalCatalog = buildCatalog(finalBundle, FIXED_DATE);
      expect(finalCatalog.domains).toHaveLength(2);

      const boundaryDomain = finalCatalog.domains.find((d) => d.manifest.id === domainId)!;
      expect(boundaryDomain).toBeDefined();

      const conceptPage = boundaryDomain.pages.find((p) => p.metadata.knowledge_id === pageKnowledgeId);
      expect(conceptPage).toBeDefined();
      expect(conceptPage!.freshness).toBe("current");
      // Prove lineage: concept.sources references the actual ingested Markdown source_id.
      expect(conceptPage!.metadata.type).toBe("business-concept");
      if (conceptPage!.metadata.type === "business-concept") {
        expect(conceptPage!.metadata.sources).toContain(mdRequest.sourceId);
      }

      // Prove the copied reference page carries the expected URL and classification.
      const refPage = boundaryDomain.pages.find(
        (p) => p.metadata.knowledge_id === mdRequest.sourceId && p.metadata.type === "source-reference",
      );
      expect(refPage).toBeDefined();
      if (refPage!.metadata.type === "source-reference") {
        expect(refPage!.metadata.source_url).toBe("https://example.com/e2e-boundary/ingest-policy");
        expect(refPage!.metadata.classification).toBe("Microsoft Confidential");
      }

      // ── Step 13: run the full governed validator post-manual-promotion ────────
      // The complete, final governed bundle (both domains) must still report
      // zero error-severity validator issues, not merely zero loader issues.
      const finalValidatorIssues = validateBundle(finalBundle, finalCatalog);
      expect(finalValidatorIssues.filter((issue) => issue.severity === "error")).toHaveLength(0);

      // ── Step 14: write projections — must not throw now that domains/ has valid content ──
      // Pass the actual validator result (not merely loader issues) into
      // writeProjections, mirroring exactly what the real `build` CLI command
      // does (see createBuild in cli.ts).
      await writeProjections(finalCatalog, finalValidatorIssues, path.join(root, "build"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
