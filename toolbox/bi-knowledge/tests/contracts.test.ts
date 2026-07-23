import { describe, expect, test } from "bun:test";

import {
  allowedTypesBySection,
  domainManifestSchema,
  pageFrontmatterSchema,
} from "../src/contracts.js";
import { parseFrontmatter } from "../src/frontmatter.js";
import { defaultSafetyConfig, scanUnsafeContent } from "../src/safety.js";

describe("domain manifest contract", () => {
  test("requires two reviewers and a stable slug", () => {
    const result = domainManifestSchema.safeParse({
      id: "Customer Support",
      title: "Customer Support",
      owner: "owner@example.com",
      reviewers: ["one"],
      review_interval_days: 180,
      summary: "Business meaning used by customer support reporting.",
    });

    expect(result.success).toBe(false);
  });
});

describe("page frontmatter contract", () => {
  test("accepts lifecycle aliases and supersession", () => {
    const page = pageFrontmatterSchema.parse({
      type: "business-rule",
      title: "Trial tenants are excluded",
      description: "Explains how trial tenants affect active counts.",
      knowledge_id: "support.rule.exclude-trials",
      owner: "owner@example.com",
      last_reviewed: "2026-07-23",
      aliases: ["rules/old-trial-rule.md"],
      superseded_by: "support.rule.exclude-evaluation-tenants",
    });

    expect(page.aliases).toEqual(["rules/old-trial-rule.md"]);
    expect(page.superseded_by).toBe("support.rule.exclude-evaluation-tenants");
  });

  test("requires reference-specific provenance", () => {
    const result = pageFrontmatterSchema.safeParse({
      type: "source-reference",
      title: "Policy",
      description: "Approved source for a business reporting policy.",
      knowledge_id: "source:support-policy",
      owner: "owner@example.com",
      last_reviewed: "2026-07-23",
    });

    expect(result.success).toBe(false);
  });

  test("keeps sections separate from semantic types", () => {
    expect(allowedTypesBySection.rules).toContain("decision");
    expect(allowedTypesBySection.concepts).not.toContain("decision");
  });
});

describe("frontmatter parser", () => {
  test("parses frontmatter and body without swallowing headings", () => {
    const parsed = parseFrontmatter("---\ntype: business-concept\n---\n# Active case\nMeaning.");
    expect(parsed.frontmatter).toEqual({ type: "business-concept" });
    expect(parsed.body).toBe("# Active case\nMeaning.");
  });

  test("rejects missing and malformed delimiters", () => {
    expect(() => parseFrontmatter("# No frontmatter")).toThrow("must start on the first line");
    expect(() => parseFrontmatter("---\ntype: [\n---\nBody")).toThrow("invalid YAML frontmatter");
  });
});

describe("safety contract", () => {
  const examples: Record<string, string> = {
    private_key: "-----BEGIN PRIVATE KEY-----",
    bearer_token: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz.123456",
    azure_devops_pat: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    client_secret: "client_secret=not-a-real-secret-value",
    password: "password=not-a-real-password",
  };

  for (const pattern of defaultSafetyConfig.patterns) {
    test(`blocks ${pattern.id}`, () => {
      const issues = scanUnsafeContent(examples[pattern.id] ?? "", "unsafe.md");
      expect(issues.map((issue) => issue.code)).toContain(`unsafe_${pattern.id}`);
    });
  }
});
