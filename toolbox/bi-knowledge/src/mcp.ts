import { readFile } from "node:fs/promises";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import type { CatalogBuild, SectionName } from "./contracts.js";
import { JsonlGapStore } from "./gap-store.js";
import { DomainRouter } from "./router.js";

export const publicToolNames = [
  "list_domains",
  "get_domain_overview",
  "search_domain",
  "get_concept",
  "get_related",
  "report_gap",
] as const;

export async function startMcpServer(catalogPath: string, gapStorePath: string): Promise<void> {
  const catalog = JSON.parse(await readFile(catalogPath, "utf8")) as CatalogBuild;
  if (catalog.schemaVersion !== "1.0") {
    throw new Error(`Unsupported catalog schema version: ${String(catalog.schemaVersion)}`);
  }
  const router = new DomainRouter(catalog, new JsonlGapStore(gapStorePath));
  const server = new McpServer({ name: "coe-bi-knowledge", version: "0.1.0" });
  registerTools(server, router, catalog);
  await server.connect(new StdioServerTransport());
}

export function registerTools(server: McpServer, router: DomainRouter, catalog: CatalogBuild): void {
  const wrap = (data: unknown): { content: Array<{ type: "text"; text: string }> } => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            provenance: {
              generatedAt: catalog.generatedAt,
              sourceRefOrCommit: catalog.sourceRefOrCommit,
            },
            data,
          },
          null,
          2,
        ),
      },
    ],
  });
  const fail = (error: unknown): {
    isError: true;
    content: Array<{ type: "text"; text: string }>;
  } => ({
    isError: true,
    content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
  });

  server.registerTool(
    "list_domains",
    { description: "List business domains with summaries, owners, and freshness." },
    async () => wrap(router.listDomains()),
  );
  server.registerTool(
    "get_domain_overview",
    {
      description: "Resolve one domain and return its overview and guided sections.",
      inputSchema: { domain: z.string().min(1) },
    },
    async ({ domain }) => {
      try {
        return wrap(router.getDomainOverview(domain));
      } catch (error) {
        return fail(error);
      }
    },
  );
  server.registerTool(
    "search_domain",
    {
      description: "Search bounded knowledge within selected sections of one domain.",
      inputSchema: {
        domain: z.string().min(1),
        query: z.string().min(1),
        sections: z
          .array(z.enum(["concepts", "processes", "rules", "events"]))
          .optional(),
        limit: z.number().int().min(1).max(5).optional(),
      },
    },
    async ({ domain, query, sections, limit }) => {
      try {
        return wrap(
          router.searchDomain(
            domain,
            query,
            sections as SectionName[] | undefined,
            limit,
          ),
        );
      } catch (error) {
        return fail(error);
      }
    },
  );
  server.registerTool(
    "get_concept",
    {
      description: "Load selected heading chunks for one stable knowledge ID.",
      inputSchema: {
        domain: z.string().min(1),
        knowledge_id: z.string().min(1),
        headings: z.array(z.string().min(1)).optional(),
        include_source_body: z.boolean().optional(),
      },
    },
    async ({ domain, knowledge_id, headings, include_source_body }) => {
      try {
        return wrap(
          router.getConcept(domain, knowledge_id, headings, include_source_body),
        );
      } catch (error) {
        return fail(error);
      }
    },
  );
  server.registerTool(
    "get_related",
    {
      description: "Traverse declared relationships from one knowledge page.",
      inputSchema: {
        domain: z.string().min(1),
        knowledge_id: z.string().min(1),
        include_references: z.boolean().optional(),
      },
    },
    async ({ domain, knowledge_id, include_references }) => {
      try {
        return wrap(router.getRelated(domain, knowledge_id, include_references));
      } catch (error) {
        return fail(error);
      }
    },
  );
  server.registerTool(
    "report_gap",
    {
      description: "Append a structured Gap Signal when governed knowledge is absent.",
      inputSchema: {
        domain: z.string().optional(),
        query: z.string().min(1),
        reason: z.enum([
          "no_domain_match",
          "ambiguous_domain",
          "no_knowledge_match",
          "missing_relationship",
        ]),
        searched_sections: z
          .array(z.enum(["concepts", "processes", "rules", "events", "references"]))
          .default([]),
        candidate_knowledge_ids: z.array(z.string()).default([]),
      },
    },
    async ({ domain, query, reason, searched_sections, candidate_knowledge_ids }) => {
      try {
        return wrap(
          await router.reportGap({
            domainId: domain,
            query,
            reason,
            searchedSections: searched_sections,
            candidateKnowledgeIds: candidate_knowledge_ids,
          }),
        );
      } catch (error) {
        return fail(error);
      }
    },
  );
}
