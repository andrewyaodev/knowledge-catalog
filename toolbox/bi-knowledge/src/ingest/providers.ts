import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import type { FetchLike } from "../ado-source.js";
import type { SourceLocator } from "./contracts.js";
import { stageBytesToFile, verifyOrRetain } from "./provider-stream.js";
import type { SupportedMimeType } from "./signatures.js";

export { ProviderStageError } from "./provider-stream.js";

export interface ProviderPolicy {
  maxSourceBytes: number;
  allowedHttpHosts: readonly string[];
  maxRedirects: number;
  requestTimeoutMs: number;
}

export interface StagedSource {
  locator: SourceLocator;
  originalLocator: string;
  canonicalLocator: string;
  stagedPath: string;
  title: string;
  extension: string;
  mimeType: SupportedMimeType;
  byteSize: number;
  rawSha256: string;
  providerItemId: string | null;
  repository: string | null;
  refOrCommit: string | null;
  gitObjectId: string | null;
  etag: string | null;
  lastModified: string | null;
  sourceDate: string | null;
}

export interface SourceProvider<T extends SourceLocator = SourceLocator> {
  stage(locator: T, stageRoot: string): Promise<StagedSource>;
}

type LocalSourceLocator = Extract<SourceLocator, { kind: "local" }>;
type HttpsSourceLocator = Extract<SourceLocator, { kind: "https" }>;

/**
 * Stages sources that already live on the local filesystem. Never mutates or
 * removes the original file; only ever writes into `stageRoot`.
 */
export class LocalIngestProvider implements SourceProvider<LocalSourceLocator> {
  public constructor(private readonly policy: ProviderPolicy) {}

  public async stage(locator: LocalSourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "local") {
      throw new Error(`LocalIngestProvider cannot stage a locator of kind "${(locator as SourceLocator).kind}"`);
    }

    const sourcePath = locator.path;
    const sourceStat = await stat(sourcePath);
    if (!sourceStat.isFile()) {
      throw new Error(`Local source is not a regular file: ${sourcePath}`);
    }
    if (sourceStat.size > this.policy.maxSourceBytes) {
      throw new Error(
        `Source exceeds the maximum allowed size of ${this.policy.maxSourceBytes} bytes: ${sourcePath}`,
      );
    }

    const extension = path.extname(sourcePath).toLowerCase();
    const stagedPath = path.join(stageRoot, `${randomUUID()}${extension}`);

    const { bytesWritten, sha256 } = await stageBytesToFile(
      createReadStream(sourcePath),
      stagedPath,
      this.policy.maxSourceBytes,
    );

    const mimeType = await verifyOrRetain(stagedPath, extension);

    return {
      locator,
      originalLocator: sourcePath,
      canonicalLocator: sourcePath,
      stagedPath,
      title: path.basename(sourcePath),
      extension,
      mimeType,
      byteSize: bytesWritten,
      rawSha256: sha256,
      providerItemId: null,
      repository: null,
      refOrCommit: null,
      gitObjectId: null,
      etag: null,
      lastModified: null,
      sourceDate: null,
    };
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Stages sources retrieved over HTTPS. Redirects are followed manually so
 * every hop -- including the initial URL -- can be checked against the host
 * allowlist before any request for it is issued.
 */
export class HttpIngestProvider implements SourceProvider<HttpsSourceLocator> {
  public constructor(
    private readonly policy: ProviderPolicy,
    private readonly fetchImpl: FetchLike,
  ) {}

  private assertAllowed(url: URL): void {
    if (url.protocol !== "https:" || !this.policy.allowedHttpHosts.includes(url.hostname)) {
      throw new Error(`URL is not allow-listed for HTTP staging: ${url.toString()}`);
    }
  }

  public async stage(locator: HttpsSourceLocator, stageRoot: string): Promise<StagedSource> {
    if (locator.kind !== "https") {
      throw new Error(`HttpIngestProvider cannot stage a locator of kind "${(locator as SourceLocator).kind}"`);
    }

    const originalUrl = locator.url;
    let currentUrl = new URL(originalUrl);
    this.assertAllowed(currentUrl);

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(
        new Error(`Request to ${originalUrl} timed out after ${this.policy.requestTimeoutMs}ms`),
      );
    }, this.policy.requestTimeoutMs);

    // The timer stays active for the entire operation -- including redirect
    // resolution, Content-Length validation, body streaming, and signature
    // verification -- and is only cleared once everything has settled, so a
    // stalled response body is bound by the same deadline as a stalled
    // connection.
    try {
      let response: Response | undefined;
      let redirectCount = 0;
      for (;;) {
        const attempt = await this.fetchImpl(currentUrl, {
          redirect: "manual",
          signal: controller.signal,
        });

        if (REDIRECT_STATUSES.has(attempt.status)) {
          // Drain the redirect response body before following the next hop
          // (or throwing below) so redirect chains never leak an unread body.
          await attempt.body?.cancel().catch(() => undefined);

          redirectCount += 1;
          if (redirectCount > this.policy.maxRedirects) {
            throw new Error(
              `Exceeded the maximum of ${this.policy.maxRedirects} redirects while staging ${originalUrl}`,
            );
          }
          const location = attempt.headers.get("location");
          if (!location) {
            throw new Error(`Redirect response from ${currentUrl.toString()} is missing a Location header`);
          }
          const nextUrl = new URL(location, currentUrl);
          this.assertAllowed(nextUrl);
          currentUrl = nextUrl;
          continue;
        }

        response = attempt;
        break;
      }

      if (!response.ok) {
        throw new Error(`Request to ${currentUrl.toString()} failed with status ${response.status}`);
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
        throw new Error(`Response from ${currentUrl.toString()} has no body`);
      }

      const extension = path.extname(currentUrl.pathname).toLowerCase();
      if (!extension) {
        throw new Error(`Unable to determine a file extension for ${currentUrl.toString()}`);
      }

      const stagedPath = path.join(stageRoot, `${randomUUID()}${extension}`);
      const { bytesWritten, sha256 } = await stageBytesToFile(
        body as AsyncIterable<Uint8Array>,
        stagedPath,
        this.policy.maxSourceBytes,
        controller.signal,
      );

      const mimeType = await verifyOrRetain(stagedPath, extension);

      const decodedName = decodeURIComponent(path.basename(currentUrl.pathname));

      return {
        locator,
        originalLocator: originalUrl,
        canonicalLocator: currentUrl.toString(),
        stagedPath,
        title: decodedName.length > 0 ? decodedName : currentUrl.hostname,
        extension,
        mimeType,
        byteSize: bytesWritten,
        rawSha256: sha256,
        providerItemId: null,
        repository: null,
        refOrCommit: null,
        gitObjectId: null,
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
        sourceDate: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
