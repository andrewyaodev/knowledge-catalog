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

// Minimal PNG: 8-byte magic header + zeros — LocalIngestProvider only checks the signature
const MINIMAL_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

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

describe("ingest-e2e", () => {
  test("full governed boundary lifecycle", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ingest-e2e-"));
    try {
      // Step 1: create workspace — empty domains/ prevents ENOENT in loadBundle
      await mkdir(path.join(root, "domains"), { recursive: true });

      // Step 2: open registry, create batch coordinator, write source files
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

      // Step 3: mark both sources converting (fromStatus must be "fingerprinted")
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

      // Step 4: finalize MD conversion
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

      // Step 5: finalize PNG conversion (nodes present, no connections/groups → requires uncertainties)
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

      // Step 6: detect near-duplicate between two format variants of the same policy text
      // Build fingerprints from the finalized envelope's normalizedTextSha256
      const mdFingerprint: DuplicateFingerprint = {
        sourceId: mdRequest.sourceId,
        canonicalLocator: policyPath,
        rawSha256: mdResult.envelope.source.raw_sha256,
        normalizedTextSha256: mdResult.envelope.conversion.normalized_text_sha256,
        simHash: mdResult.envelope.conversion.near_duplicate_fingerprint,
      };
      // Simulate a "known" source that has the same normalized text but lives at a different path
      const knownVariantFingerprint: DuplicateFingerprint = {
        sourceId: `source:${randomUUID()}`,
        canonicalLocator: "/legacy/archive/boundary-policy.docx",
        rawSha256: "c".repeat(64),
        normalizedTextSha256: mdResult.envelope.conversion.normalized_text_sha256,
        simHash: mdResult.envelope.conversion.near_duplicate_fingerprint,
      };

      const duplicates = analyzeDuplicates(mdFingerprint, [knownVariantFingerprint], 10);
      expect(duplicates).toHaveLength(1);
      expect(duplicates[0]!.kind).toBe("format-variant");

      // Step 7: build promotion proposal for the MD source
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

      // Mark the MD source as promotion-proposed (fromStatus must be "converted")
      await coordinator.markPromotionProposed({
        sourceId: mdRequest.sourceId,
        sourceVersionId: mdRequest.sourceVersionId,
        ingestId,
        fromStatus: "converted",
      });

      // Step 8: assert isolation — proposal lives under ingest/, not domains/
      const proposalContent = await readFile(proposal.proposedPath, "utf8");
      expect(proposalContent).toContain(pageKnowledgeId);
      expect(proposal.proposedPath).toContain(path.join("ingest", "batches"));

      const referenceContent = await readFile(proposal.referencePaths[0]!, "utf8");
      expect(referenceContent).toContain(mdRequest.sourceId);

      const reviewContent = await readFile(proposal.reviewPath, "utf8");
      const reviewDoc = JSON.parse(reviewContent) as { domain_id: string; section: string };
      expect(reviewDoc.domain_id).toBe(domainId);
      expect(reviewDoc.section).toBe("concepts");

      // Step 9: loadBundle pre-promotion → no_domains error; do NOT call writeProjections
      const source = new LocalKnowledgeSource(root);
      const preBundle = await loadBundle(source);
      expect(preBundle.issues.some((issue) => issue.code === "no_domains")).toBe(true);
      expect(preBundle.domains).toHaveLength(0);
      const preCatalog = buildCatalog(preBundle, new Date("2026-07-28T00:00:00Z"));
      expect(preCatalog.domains).toHaveLength(0);

      // Step 10: manually copy proposal to domains/ — simulates human promotion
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
          `# E2E Boundary`,
          ``,
          `Domain for validating the ingest boundary lifecycle end to end.`,
          ``,
          `## Guided Investigation Paths`,
          ``,
          `- Start with Ingest boundary to understand the isolation contract.`,
          `- Follow the staging path to trace promoted content back to its source.`,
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

      // Step 11: loadBundle post-promotion → no errors
      const postBundle = await loadBundle(source);
      expect(postBundle.issues.filter((issue) => issue.severity === "error")).toHaveLength(0);
      expect(postBundle.domains).toHaveLength(1);

      // Step 12: build catalog and assert provenance + freshness
      const postCatalog = buildCatalog(postBundle, new Date("2026-07-28T00:00:00Z"));
      expect(postCatalog.domains).toHaveLength(1);

      const domain = postCatalog.domains[0]!;
      expect(domain.manifest.id).toBe(domainId);

      const conceptPage = domain.pages.find((p) => p.metadata.knowledge_id === pageKnowledgeId);
      expect(conceptPage).toBeDefined();
      expect(conceptPage!.provenance.sourceKind).toBe("local");
      expect(conceptPage!.freshness).toBe("current");

      // Step 13: write projections — must not throw now that domains/ has valid content
      await writeProjections(postCatalog, postBundle.issues, path.join(root, "build"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
