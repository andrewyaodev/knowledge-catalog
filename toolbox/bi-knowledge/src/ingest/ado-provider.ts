import { randomUUID } from "node:crypto";
import path from "node:path";

import {
  classifyAzureDevOpsFailure,
  getAzureCliAccessToken,
  type AccessTokenProvider,
  type FetchLike,
} from "../ado-source.js";
import { normalizeRelativePath } from "../source.js";
import type { SourceLocator } from "./contracts.js";
import { ProviderStageError, stageBytesToFile, verifyOrRetain } from "./provider-stream.js";
import type { ProviderPolicy, SourceProvider, StagedSource } from "./providers.js";

const ADO_INGEST_PREFIX = "ado_ingest";

export type AzureDevOpsSourceLocator = Extract<
  SourceLocator,
  { kind: "azure_devops_git" | "azure_devops_wiki" }
>;

/**
 * Identifies a single Azure DevOps repository (Git or wiki-backed) that is
 * permitted for ingestion, together with the path prefixes within it that
 * may be fetched. An entry with an `allowedPaths` value ending in `/**`
 * allow-lists an entire subtree; any other value must match exactly -- the
 * same convention `ado-source.ts` uses.
 */
export interface AzureDevOpsRepositoryAllowlistEntry {
  readonly organization: string;
  readonly project: string;
  readonly repository: string;
  readonly allowedPaths: readonly string[];
}

/**
 * Extends the shared provider policy with the Azure DevOps repository/path
 * allowlist. `allowedRepositories` is checked in full -- organization,
 * project, repository, and normalized path -- before any token is acquired
 * or request issued.
 */
export interface AzureDevOpsIngestPolicy extends ProviderPolicy {
  readonly allowedRepositories: readonly AzureDevOpsRepositoryAllowlistEntry[];
}

/**
 * Stages sources retrieved from Azure DevOps Git repositories and wiki
 * (git-backed) repositories through a single allow-listed Items API request
 * per source. Never lists or enumerates repository contents and never
 * mutates or deletes anything upstream -- it only streams the exact blob at
 * `path`@`ref` into the local staging boundary.
 */
export class AzureDevOpsIngestProvider implements SourceProvider<AzureDevOpsSourceLocator> {
  public constructor(
    private readonly policy: AzureDevOpsIngestPolicy,
    private readonly fetchImpl: FetchLike,
    private readonly tokenProvider: AccessTokenProvider = getAzureCliAccessToken,
  ) {}

  public async stage(locator: AzureDevOpsSourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "azure_devops_git" && locator.kind !== "azure_devops_wiki") {
      throw new Error(
        `AzureDevOpsIngestProvider cannot stage a locator of kind "${(locator as SourceLocator).kind}"`,
      );
    }

    const extension = path.extname(locator.path).toLowerCase();
    if (!extension) {
      throw new Error(`Unable to determine a file extension for ${locator.path}`);
    }

    // Allowlist enforcement runs before any token acquisition or network
    // call -- a blocked repository or path must never cause authentication
    // or a request to be attempted at all.
    const normalizedPath = this.assertAllowed(locator);
    const normalizedRef = locator.ref.replace(/^refs\/heads\//, "");

    const url = this.buildItemsUrl(locator, normalizedPath, normalizedRef);
    const originalLocator = this.buildOriginalLocator(locator);
    const canonicalLocator = this.buildCanonicalLocator(locator, normalizedPath, normalizedRef);

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(
        new Error(`Request to ${originalLocator} timed out after ${this.policy.requestTimeoutMs}ms`),
      );
    }, this.policy.requestTimeoutMs);

    try {
      const token = await this.tokenProvider();
      const response = await this.fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(
          `Azure DevOps responded with ${response.status}${detail ? `: ${detail}` : ""}`,
        );
      }

      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader !== null) {
        const declaredLength = Number(contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > this.policy.maxSourceBytes) {
          throw new Error(
            `Content-Length ${declaredLength} exceeds the maximum allowed size of ${this.policy.maxSourceBytes} bytes`,
          );
        }
      }

      const body = response.body;
      if (!body) {
        throw new Error("Malformed Azure DevOps response: missing content");
      }

      const stagedPath = path.join(stageRoot, `${randomUUID()}${extension}`);
      const { bytesWritten, sha256 } = await stageBytesToFile(
        body as AsyncIterable<Uint8Array>,
        stagedPath,
        this.policy.maxSourceBytes,
        controller.signal,
      );

      const mimeType = await verifyOrRetain(stagedPath, extension);

      return {
        locator,
        originalLocator,
        canonicalLocator,
        stagedPath,
        title: path.basename(locator.path),
        extension,
        mimeType,
        byteSize: bytesWritten,
        rawSha256: sha256,
        // Azure DevOps' Items API never returns a documented, authoritative
        // item or git-object identifier in this repository's contract.
        // `x-vss-e2eid` is a request correlation ID (for support/telemetry),
        // not an object identity, and must never be treated as one. ETags
        // are opaque cache validators, not necessarily git blob SHAs, so
        // neither field is derived from response headers here -- both stay
        // explicitly null, and the raw ETag is preserved separately below.
        providerItemId: null,
        repository: locator.repository,
        // Honestly reflects the ref that was requested; the Items API
        // response used here does not resolve or return a specific commit,
        // so this must never be presented as a resolved commit SHA.
        refOrCommit: locator.ref,
        gitObjectId: null,
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
        sourceDate: null,
      };
    } catch (error) {
      if (error instanceof ProviderStageError) {
        throw error;
      }
      const code = classifyAzureDevOpsFailure(error);
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[${ADO_INGEST_PREFIX}:${code}] ${detail}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Validates that `locator` names an allow-listed organization/project/
   * repository and that its normalized path falls within that entry's
   * allowed path prefixes, mirroring the convention in `ado-source.ts`.
   * `normalizeRelativePath` rejects traversal, absolute, and drive-letter
   * paths outright, so a malformed path fails closed before any allowlist
   * comparison is even attempted. Runs before token acquisition or fetch.
   */
  private assertAllowed(locator: AzureDevOpsSourceLocator): string {
    // `locator.path` always carries the leading "/" that Azure DevOps Items
    // API paths use; strip it before normalizing so it is treated as
    // relative (matching the `ado-source.ts` convention) rather than
    // rejected as an absolute path.
    const normalized = normalizeRelativePath(locator.path.replace(/^\/+/, ""));
    const entry = this.policy.allowedRepositories.find(
      (candidate) =>
        candidate.organization === locator.organization &&
        candidate.project === locator.project &&
        candidate.repository === locator.repository,
    );
    if (!entry) {
      throw new Error(
        `Repository is not allow-listed: ${locator.organization}/${locator.project}/${locator.repository}`,
      );
    }

    const allowed = entry.allowedPaths.some((pattern) => {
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

  private buildItemsUrl(
    locator: AzureDevOpsSourceLocator,
    normalizedPath: string,
    normalizedRef: string,
  ): URL {
    const organization = encodeURIComponent(locator.organization);
    const project = encodeURIComponent(locator.project);
    const repository = encodeURIComponent(locator.repository);
    const url = new URL(
      `https://dev.azure.com/${organization}/${project}/_apis/git/repositories/${repository}/items`,
    );
    url.searchParams.set("path", `/${normalizedPath}`);
    url.searchParams.set("download", "true");
    url.searchParams.set("includeContentMetadata", "true");
    url.searchParams.set("versionDescriptor.version", normalizedRef);
    url.searchParams.set("versionDescriptor.versionType", "branch");
    url.searchParams.set("api-version", "7.1");
    return url;
  }

  /** An honest, unnormalized echo of exactly what was requested. */
  private buildOriginalLocator(locator: AzureDevOpsSourceLocator): string {
    return `${locator.kind}://${locator.organization}/${locator.project}/${locator.repository}${locator.path}@${locator.ref}`;
  }

  /**
   * A stable provider identity derived only from normalized kind,
   * organization, project, repository, path, and ref -- deliberately
   * excluding `api-version`, `download`, and other Items API request
   * mechanics so the identity does not change if those mechanics do.
   */
  private buildCanonicalLocator(
    locator: AzureDevOpsSourceLocator,
    normalizedPath: string,
    normalizedRef: string,
  ): string {
    return `${locator.kind}://${locator.organization}/${locator.project}/${locator.repository}/${normalizedPath}@${normalizedRef}`;
  }
}
