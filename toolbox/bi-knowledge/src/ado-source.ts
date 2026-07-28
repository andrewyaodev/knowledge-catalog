import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { KnowledgeSource, SourceFile } from "./contracts.js";
import { normalizeRelativePath, sha256 } from "./source.js";

const execFileAsync = promisify(execFile);
const azureDevOpsResource = "499b84ac-1321-427f-aa17-267ca6975798";

export interface AzureDevOpsSourceConfig {
  organization: string;
  project: string;
  repository: string;
  ref: string;
  allowedPaths: readonly string[];
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type AccessTokenProvider = () => Promise<string>;

let azureCliTokenCache: { token: string; expiresAtMs: number } | undefined;

export type AzureDevOpsFailureCode =
  | "authentication"
  | "permission"
  | "not_found"
  | "network"
  | "malformed_response"
  | "unknown";

export function classifyAzureDevOpsFailure(error: unknown): AzureDevOpsFailureCode {
  const text = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (text.includes("401") || text.includes("unauthorized") || text.includes("access token")) {
    return "authentication";
  }
  if (text.includes("403") || text.includes("forbidden")) {
    return "permission";
  }
  if (text.includes("404") || text.includes("not found") || text.includes("allow-listed")) {
    return "not_found";
  }
  if (
    text.includes("fetch failed") ||
    text.includes("network") ||
    text.includes("timeout") ||
    text.includes("enotfound") ||
    text.includes("econnreset")
  ) {
    return "network";
  }
  if (text.includes("malformed") || text.includes("missing content")) {
    return "malformed_response";
  }
  return "unknown";
}

export async function getAzureCliAccessToken(): Promise<string> {
  const now = Date.now();
  if (azureCliTokenCache && azureCliTokenCache.expiresAtMs > now + 5 * 60_000) {
    return azureCliTokenCache.token;
  }
  const args = [
    "account",
    "get-access-token",
    "--resource",
    azureDevOpsResource,
    "--output",
    "json",
    "--only-show-errors",
  ];
  const executable = process.platform === "win32" ? "az.cmd" : "az";
  const { stdout } = await execFileAsync(executable, args, {
    timeout: 90_000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  });
  const result = JSON.parse(stdout) as {
    accessToken?: unknown;
    expires_on?: unknown;
    expiresOn?: unknown;
  };
  if (typeof result.accessToken !== "string" || result.accessToken.trim().length === 0) {
    throw new Error("Azure CLI returned an empty Azure DevOps access token");
  }
  const expiresAtMs =
    typeof result.expires_on === "number"
      ? result.expires_on * 1000
      : typeof result.expiresOn === "string" && Number.isFinite(Date.parse(result.expiresOn))
        ? Date.parse(result.expiresOn)
        : now + 30 * 60_000;
  azureCliTokenCache = { token: result.accessToken.trim(), expiresAtMs };
  return azureCliTokenCache.token;
}

export class AzureDevOpsKnowledgeSource implements KnowledgeSource {
  public constructor(
    private readonly config: AzureDevOpsSourceConfig,
    private readonly fetcher: FetchLike = fetch,
    private readonly tokenProvider: AccessTokenProvider = getAzureCliAccessToken,
  ) {}

  public async getFile(relativePath: string): Promise<SourceFile> {
    const allowedPath = this.assertAllowed(relativePath);
    const url = this.buildItemsUrl({ path: `/${allowedPath}`, includeContent: "true" });
    const response = await this.request(url);
    const body = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    let content = body;
    if (contentType.toLowerCase().includes("application/json")) {
      const result = JSON.parse(body) as { content?: unknown };
      if (typeof result.content !== "string") {
        throw new Error("Malformed Azure DevOps response: missing content");
      }
      content = result.content;
    }

    return {
      content,
      metadata: {
        sourceKind: "azure_devops",
        sourcePath: allowedPath,
        sourceRefOrCommit: this.config.ref,
        contentHash: sha256(content),
        repository: this.config.repository,
      },
    };
  }

  public async listFiles(relativePath: string): Promise<string[]> {
    const allowedPath = this.assertAllowed(relativePath);
    const url = this.buildItemsUrl({ scopePath: `/${allowedPath}`, recursionLevel: "Full" });
    const response = await this.request(url);
    const result = (await response.json()) as {
      value?: Array<{ path?: unknown; gitObjectType?: unknown; isFolder?: unknown }>;
    };
    if (!Array.isArray(result.value)) {
      throw new Error("Malformed Azure DevOps response: missing file listing");
    }
    return result.value
      .filter((item) => item.gitObjectType === "blob" || item.isFolder === false)
      .map((item) =>
        typeof item.path === "string"
          ? normalizeRelativePath(item.path.replace(/^\/+/, ""))
          : "",
      )
      .filter(Boolean)
      .sort();
  }

  private assertAllowed(relativePath: string): string {
    const normalized = normalizeRelativePath(relativePath);
    const allowed = this.config.allowedPaths.some((pattern) => {
      const normalizedPattern = normalizeRelativePath(pattern.replace(/\/\*\*$/, ""));
      return pattern.endsWith("/**")
        ? normalized === normalizedPattern || normalized.startsWith(`${normalizedPattern}/`)
        : normalized === normalizedPattern;
    });
    if (!allowed) {
      throw new Error(`Source path is not allow-listed: ${normalized}`);
    }
    return normalized;
  }

  private buildItemsUrl(parameters: Record<string, string>): URL {
    const organization = encodeURIComponent(this.config.organization);
    const project = encodeURIComponent(this.config.project);
    const repository = encodeURIComponent(this.config.repository);
    const url = new URL(
      `https://dev.azure.com/${organization}/${project}/_apis/git/repositories/${repository}/items`,
    );
    for (const [key, value] of Object.entries(parameters)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set("versionDescriptor.version", this.config.ref.replace(/^refs\/heads\//, ""));
    url.searchParams.set("versionDescriptor.versionType", "branch");
    url.searchParams.set("api-version", "7.1");
    return url;
  }

  private async request(url: URL): Promise<Response> {
    try {
      const token = await this.tokenProvider();
      const response = await this.fetcher(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`Azure DevOps responded with ${response.status}: ${await response.text()}`);
      }
      return response;
    } catch (error) {
      const code = classifyAzureDevOpsFailure(error);
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[ado_source:${code}] ${detail}`);
    }
  }
}
