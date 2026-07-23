import { createHash } from "node:crypto";

import type { AccessTokenProvider, FetchLike } from "./ado-source.js";
import { getAzureCliAccessToken } from "./ado-source.js";

export interface FreshnessPage {
  knowledgeId: string;
  title: string;
  path: string;
  owner: string;
  freshness: "current" | "due_soon" | "stale";
  reviewDueOn: string;
}

export interface FreshnessDomain {
  domainId: string;
  domainTitle: string;
  owner: string;
  reviewers: string[];
  freshness: "current" | "due_soon" | "stale";
  duePages: FreshnessPage[];
}

export interface FreshnessReport {
  generatedAt: string;
  sourceRefOrCommit: string;
  domains: FreshnessDomain[];
}

export interface WorkItemSyncResult {
  domainId: string;
  action: "created" | "updated";
  workItemId: number;
}

export interface AzureDevOpsWorkItemConfig {
  organizationUrl: string;
  project: string;
  workItemType?: string;
  areaPath?: string;
  tags?: string[];
  terminalStates?: string[];
}

interface PatchOperation {
  op: "add";
  path: string;
  value: string;
}

export class AzureDevOpsWorkItemClient {
  public constructor(
    private readonly config: AzureDevOpsWorkItemConfig,
    private readonly fetcher: FetchLike = fetch,
    private readonly tokenProvider: AccessTokenProvider = getAzureCliAccessToken,
  ) {}

  public async syncFreshnessQueue(report: FreshnessReport): Promise<WorkItemSyncResult[]> {
    const results: WorkItemSyncResult[] = [];
    for (const domain of report.domains.filter((candidate) =>
      candidate.duePages.some((page) => page.freshness === "stale"),
    )) {
      const title = `[BI Knowledge Review] ${domain.domainTitle}`;
      const existingId = await this.findOpenWorkItem(domain.domainId);
      const operations = this.buildPatch(domain, title, report);
      if (existingId === undefined) {
        const created = await this.requestJson<{ id?: unknown }>(
          `${this.baseUrl()}/_apis/wit/workitems/$${encodeURIComponent(this.config.workItemType ?? "Task")}?api-version=7.1`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json-patch+json" },
            body: JSON.stringify(operations),
          },
        );
        if (typeof created.id !== "number") {
          throw new Error(`Malformed Azure DevOps work item create response for ${domain.domainId}`);
        }
        results.push({ domainId: domain.domainId, action: "created", workItemId: created.id });
      } else {
        await this.requestJson(
          `${this.baseUrl()}/_apis/wit/workitems/${existingId}?api-version=7.1`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json-patch+json" },
            body: JSON.stringify(operations),
          },
        );
        results.push({ domainId: domain.domainId, action: "updated", workItemId: existingId });
      }
    }
    return results;
  }

  private async findOpenWorkItem(domainId: string): Promise<number | undefined> {
    const identityTag = this.identityTag(domainId).replace(/'/g, "''");
    const terminalStates = this.config.terminalStates ?? ["Closed", "Done", "Removed"];
    const terminalClause =
      terminalStates.length > 0
        ? `AND [System.State] NOT IN (${terminalStates
            .map((state) => `'${state.replace(/'/g, "''")}'`)
            .join(", ")}) `
        : "";
    const result = await this.requestJson<{ workItems?: Array<{ id?: unknown }> }>(
      `${this.baseUrl()}/_apis/wit/wiql?api-version=7.1`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query:
            "SELECT [System.Id] FROM WorkItems " +
            `WHERE [System.TeamProject] = @project AND [System.Tags] CONTAINS '${identityTag}' ` +
            terminalClause +
            "ORDER BY [System.ChangedDate] DESC",
        }),
      },
    );
    const id = result.workItems?.[0]?.id;
    return typeof id === "number" ? id : undefined;
  }

  private buildPatch(
    domain: FreshnessDomain,
    title: string,
    report: FreshnessReport,
  ): PatchOperation[] {
    const stalePages = domain.duePages.filter((page) => page.freshness === "stale");
    const description = [
      `<p>Business domain knowledge is overdue for authorized review.</p>`,
      `<p><strong>Domain:</strong> ${escapeHtml(domain.domainTitle)}<br/>`,
      `<strong>Owner:</strong> ${escapeHtml(domain.owner)}<br/>`,
      `<strong>Source ref:</strong> ${escapeHtml(report.sourceRefOrCommit)}</p>`,
      "<ul>",
      ...stalePages.map(
        (page) =>
          `<li>${escapeHtml(page.title)} (${escapeHtml(page.knowledgeId)}) — due ${escapeHtml(page.reviewDueOn)}</li>`,
      ),
      "</ul>",
      `<p>Authorized reviewers: ${domain.reviewers.map(escapeHtml).join(", ")}</p>`,
    ].join("");
    const operations: PatchOperation[] = [
      { op: "add", path: "/fields/System.Title", value: title },
      { op: "add", path: "/fields/System.Description", value: description },
      { op: "add", path: "/fields/System.AssignedTo", value: domain.owner },
      {
        op: "add",
        path: "/fields/System.Tags",
        value: [
          ...new Set([
            "bi-knowledge-review",
            this.identityTag(domain.domainId),
            ...(this.config.tags ?? []),
          ]),
        ].join("; "),
      },
    ];
    if (this.config.areaPath) {
      operations.push({ op: "add", path: "/fields/System.AreaPath", value: this.config.areaPath });
    }
    return operations;
  }

  private baseUrl(): string {
    return `${this.config.organizationUrl.replace(/\/+$/, "")}/${encodeURIComponent(this.config.project)}`;
  }

  private identityTag(domainId: string): string {
    const digest = createHash("sha256").update(domainId).digest("hex");
    return `bi-knowledge-domain:${digest}`;
  }

  private async requestJson<T = unknown>(url: string, init: RequestInit): Promise<T> {
    const token = await this.tokenProvider();
    const response = await this.fetcher(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(`Azure DevOps Work Items API responded with ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as T;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
