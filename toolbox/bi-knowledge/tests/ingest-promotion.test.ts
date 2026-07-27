import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { stringify as stringifyYaml } from "yaml";

import {
  buildPromotionProposal,
  validatePromotionProposal,
  type PromotionProposalInput,
  type PromotionReviewDocument,
} from "../src/ingest/promotion.js";
import { buildIngestReport, type IngestReportInput } from "../src/ingest/reports.js";

/** A minimal, schema-valid proposal input shared by every `buildPromotionProposal` test below; individual tests override only the fields they care about. */
function baseInput(): PromotionProposalInput {
  return {
    repositoryRoot: "",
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
  };
}

async function withTempRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "ingest-promotion-"));
  try {
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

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

  test("rejects a source reference whose permalink is not HTTPS", async () => {
    await withTempRoot(async (root) => {
      const input = baseInput();
      input.repositoryRoot = root;
      (input.sourceReference as { source_url: string }).source_url = "http://insecure.example.com/doc";

      await expect(buildPromotionProposal(input)).rejects.toThrow(/https/i);
    });
  });

  test("rejects a source reference not listed among the page's declared sources", async () => {
    await withTempRoot(async (root) => {
      const input = baseInput();
      input.repositoryRoot = root;
      (input.page as { sources: string[] }).sources = ["source:99999999-9999-4999-8999-999999999999"];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/sources/i);
    });
  });

  test("rejects a proposal with no supporting source-version evidence", async () => {
    await withTempRoot(async (root) => {
      const input = baseInput();
      input.repositoryRoot = root;
      (input.evidence as { sourceVersionIds: string[] }).sourceVersionIds = [];

      await expect(buildPromotionProposal(input)).rejects.toThrow(/evidence/i);
    });
  });

  test("rejects a proposed knowledge ID that collides with the current governed catalog", async () => {
    await withTempRoot(async (root) => {
      const domainDir = path.join(root, "domains", "customer-support");
      await mkdir(path.join(domainDir, "concepts"), { recursive: true });
      await writeFile(
        path.join(domainDir, "domain.yaml"),
        stringifyYaml({
          id: "customer-support",
          title: "Customer support",
          owner: "owner@example.com",
          reviewers: ["reviewer-a@example.com", "reviewer-b@example.com"],
          review_interval_days: 90,
          summary: "Support domain used to validate promotion catalog collisions in this test.",
        }),
        "utf8",
      );
      await writeFile(
        path.join(domainDir, "concepts", "escalated-case.md"),
        [
          "---",
          "type: business-concept",
          "title: Escalated case",
          "description: Already governed escalation definition.",
          "knowledge_id: support.concept.escalated-case",
          "owner: owner@example.com",
          "last_reviewed: 2026-07-01",
          "---",
          "# Escalated case",
          "",
          "Already governed.",
          "",
        ].join("\n"),
        "utf8",
      );

      const input = baseInput();
      input.repositoryRoot = root;

      await expect(buildPromotionProposal(input)).rejects.toThrow(/collis/i);
    });
  });

  test("rejects re-proposing a page that already has a proposal on disk", async () => {
    // Knowledge IDs are schema-enforced lowercase, so a genuinely
    // differently-cased collision can never reach this guard through valid
    // input; the reachable, meaningful case this guard protects against is
    // an exact repeat proposal (or, on a case-insensitive filesystem, any
    // other differently-cased file that already occupies the same path)
    // silently overwriting an already-written proposal.
    await withTempRoot(async (root) => {
      const input = baseInput();
      input.repositoryRoot = root;
      await buildPromotionProposal(input);

      const secondInput = baseInput();
      secondInput.repositoryRoot = root;

      await expect(buildPromotionProposal(secondInput)).rejects.toThrow(/collis|exist/i);
    });
  });

  test("records the domain's reviewer group and page owner in the review package", async () => {
    await withTempRoot(async (root) => {
      const domainDir = path.join(root, "domains", "customer-support");
      await mkdir(domainDir, { recursive: true });
      await writeFile(
        path.join(domainDir, "domain.yaml"),
        stringifyYaml({
          id: "customer-support",
          title: "Customer support",
          owner: "owner@example.com",
          reviewers: ["reviewer-a@example.com", "reviewer-b@example.com"],
          review_interval_days: 90,
          summary: "Support domain used to validate reviewer sourcing in this test suite.",
        }),
        "utf8",
      );

      const input = baseInput();
      input.repositoryRoot = root;

      const result = await buildPromotionProposal(input);
      const review = JSON.parse(await readFile(result.reviewPath, "utf8")) as PromotionReviewDocument;

      expect(review.owner).toBe("owner@example.com");
      expect(review.reviewer_group).toEqual(["reviewer-a@example.com", "reviewer-b@example.com"]);
      expect(review.source_version_ids).toEqual([
        "source-version:33333333-3333-4333-8333-333333333333",
      ]);
    });
  });
});

describe("validatePromotionProposal", () => {
  function baseReview(): PromotionReviewDocument {
    return {
      schema_version: "1.0",
      ingest_id: "ingest:11111111-1111-4111-8111-111111111111",
      domain_id: "customer-support",
      section: "concepts",
      knowledge_id: "support.concept.escalated-case",
      source_reference_knowledge_id: "source:22222222-2222-4222-8222-222222222222",
      source_version_ids: ["source-version:33333333-3333-4333-8333-333333333333"],
      duplicate_decisions: [],
      provider_status: "verified",
      warnings: [],
      uncertainties: [],
      owner: "owner@example.com",
      reviewer_group: ["reviewer-a@example.com", "reviewer-b@example.com"],
      proposed_at: "2026-07-27T00:00:00.000Z",
    };
  }

  test("accepts a complete, evidenced, reviewed proposal", () => {
    const result = validatePromotionProposal(baseReview());
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  test("rejects a proposal without a domain reviewer group", () => {
    const review = baseReview();
    review.reviewer_group = [];

    const result = validatePromotionProposal(review);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /reviewer/i.test(issue))).toBe(true);
  });

  test("rejects a proposal without source evidence", () => {
    const review = baseReview();
    review.source_version_ids = [];

    const result = validatePromotionProposal(review);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /evidence/i.test(issue))).toBe(true);
  });

  test("rejects a proposal carrying an unresolved duplicate candidate", () => {
    const review = baseReview();
    review.duplicate_decisions = [
      {
        sourceId: "source:44444444-4444-4444-8444-444444444444",
        kind: "possible-duplicate",
        evidence: ["simhash64 distance 4 is within the configured threshold of 8"],
        simHashDistance: 4,
        humanClassification: null,
      },
    ];

    const result = validatePromotionProposal(review);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /duplicate/i.test(issue))).toBe(true);
  });

  test("rejects a proposal with a hidden (unsurfaced) provider warning", () => {
    const review = baseReview();
    review.provider_status = "provider_changed";
    review.warnings = [];

    const result = validatePromotionProposal(review);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => /provider/i.test(issue))).toBe(true);
  });
});

describe("buildIngestReport", () => {
  function baseReportInput(): IngestReportInput {
    return {
      ingestId: "ingest:11111111-1111-4111-8111-111111111111",
      sources: [
        {
          sourceId: "source:22222222-2222-4222-8222-222222222222",
          sourceVersionId: "source-version:33333333-3333-4333-8333-333333333333",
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
});
