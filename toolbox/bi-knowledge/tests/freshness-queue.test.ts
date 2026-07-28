import { describe, expect, test } from "bun:test";

import {
  AzureDevOpsWorkItemClient,
  type FreshnessReport,
} from "../src/ado-work-items.js";

const report: FreshnessReport = {
  generatedAt: "2027-03-01T00:00:00.000Z",
  sourceRefOrCommit: "refs/heads/main",
  domains: [
    {
      domainId: "customer-support",
      domainTitle: "Customer Support",
      owner: "owner@example.com",
      reviewers: ["reviewer-one", "reviewer-two"],
      freshness: "stale",
      duePages: [
        {
          knowledgeId: "support.concept.active-case",
          title: "Active case",
          path: "domains/customer-support/concepts/active-case.md",
          owner: "owner@example.com",
          freshness: "stale",
          reviewDueOn: "2027-01-19",
        },
      ],
    },
    {
      domainId: "subscriptions",
      domainTitle: "Subscriptions",
      owner: "subscriptions@example.com",
      reviewers: ["reviewer-one", "reviewer-two"],
      freshness: "due_soon",
      duePages: [
        {
          knowledgeId: "subscriptions.concept.active",
          title: "Active subscription",
          path: "domains/subscriptions/concepts/active.md",
          owner: "subscriptions@example.com",
          freshness: "due_soon",
          reviewDueOn: "2027-03-15",
        },
      ],
    },
  ],
};

describe("freshness work item queue", () => {
  test("creates exactly one work item per stale domain", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = input.toString();
      requests.push({ url, init });
      if (url.includes("/wiql")) {
        return Response.json({ workItems: [] });
      }
      return Response.json({ id: 42 });
    };
    const client = new AzureDevOpsWorkItemClient(
      {
        organizationUrl: "https://dev.azure.com/MSSCOE",
        project: "MSS COE",
      },
      fetcher,
      async () => "token",
    );

    const result = await client.syncFreshnessQueue(report);

    expect(result).toEqual([{ domainId: "customer-support", action: "created", workItemId: 42 }]);
    expect(requests).toHaveLength(2);
    const createBody = JSON.parse(String(requests[1]?.init?.body)) as Array<{
      path: string;
      value: string;
    }>;
    expect(createBody.find((operation) => operation.path === "/fields/System.Title")?.value).toBe(
      "[BI Knowledge Review] Customer Support",
    );
    expect(JSON.stringify(createBody)).toContain("support.concept.active-case");
    const identityTag = String(
      createBody.find((operation) => operation.path === "/fields/System.Tags")?.value,
    ).match(/bi-knowledge-domain:[a-f0-9]{64}/)?.[0];
    expect(identityTag).toBeTruthy();
    expect(JSON.stringify(createBody)).not.toContain("subscriptions.concept.active");
    const query = JSON.parse(String(requests[0]?.init?.body)) as { query: string };
    expect(query.query).toContain(`[System.Tags] CONTAINS '${identityTag}'`);
    expect(query.query).toContain("'Closed', 'Done', 'Removed'");
  });

  test("updates an existing domain review item instead of duplicating it", async () => {
    const requests: string[] = [];
    const fetcher = async (input: string | URL | Request): Promise<Response> => {
      const url = input.toString();
      requests.push(url);
      return url.includes("/wiql")
        ? Response.json({ workItems: [{ id: 77 }] })
        : Response.json({ id: 77 });
    };
    const client = new AzureDevOpsWorkItemClient(
      { organizationUrl: "https://dev.azure.com/MSSCOE", project: "MSS COE" },
      fetcher,
      async () => "token",
    );

    const result = await client.syncFreshnessQueue(report);
    expect(result[0]).toEqual({ domainId: "customer-support", action: "updated", workItemId: 77 });
    expect(requests[1]).toContain("/workitems/77");
  });
});
