import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { once } from "node:events";
import { finished } from "node:stream/promises";
import path from "node:path";

import {
  classifyAzureDevOpsFailure,
  getAzureCliAccessToken,
  type AccessTokenProvider,
  type FetchLike,
} from "../ado-source.js";
import type { SourceLocator } from "./contracts.js";
import {
  ProviderStageError,
  type ProviderPolicy,
  type SourceProvider,
  type StagedSource,
} from "./providers.js";
import { verifySupportedSignature, type SupportedMimeType } from "./signatures.js";

const ADO_INGEST_PREFIX = "ado_ingest";
const GIT_OBJECT_ID_PATTERN = /^[0-9a-f]{40}$/i;

export type AzureDevOpsSourceLocator = Extract<
  SourceLocator,
  { kind: "azure_devops_git" | "azure_devops_wiki" }
>;

interface StreamResult {
  bytesWritten: number;
  sha256: string;
}

/**
 * Races `promise` against `signal`'s `"abort"` event, rejecting immediately
 * once the signal fires even if `promise` itself never settles. See the
 * matching helper in `providers.ts` for the full rationale; this copy keeps
 * the ADO provider self-contained without modifying the Task 3 staging
 * boundary.
 */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new Error("Aborted"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error("Aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (result) => {
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function nextOrAbort<T>(iterator: AsyncIterator<T>, signal: AbortSignal): Promise<IteratorResult<T>> {
  return raceAbort(iterator.next(), signal);
}

/**
 * Streams `source` to `destinationPath`, hashing bytes as they arrive and
 * failing closed the instant the running total exceeds `maxBytes`. On any
 * failure the partially-written destination file is removed so incomplete
 * downloads never linger on disk.
 */
async function stageBytesToFile(
  source: AsyncIterable<Uint8Array>,
  destinationPath: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<StreamResult> {
  await mkdir(path.dirname(destinationPath), { recursive: true });
  const hash = createHash("sha256");
  const writeStream = createWriteStream(destinationPath);
  let bytesWritten = 0;

  try {
    const iterator = source[Symbol.asyncIterator]();
    for (;;) {
      const { value, done } = await nextOrAbort(iterator, signal);
      if (done) {
        break;
      }
      const chunk = value;
      bytesWritten += chunk.length;
      if (bytesWritten > maxBytes) {
        throw new Error(`Source exceeds the maximum allowed size of ${maxBytes} bytes`);
      }
      hash.update(chunk);
      if (!writeStream.write(chunk)) {
        await raceAbort(once(writeStream, "drain"), signal);
      }
    }
    writeStream.end();
    await finished(writeStream);
  } catch (error) {
    if (!writeStream.destroyed) {
      writeStream.destroy();
      await finished(writeStream).catch(() => undefined);
    }
    await rm(destinationPath, { force: true });
    throw error;
  }

  return { bytesWritten, sha256: hash.digest("hex") };
}

/** Wraps a signature-verification failure as a retained-file stage error. */
async function verifyOrRetain(stagedPath: string, extension: string): Promise<SupportedMimeType> {
  try {
    return await verifySupportedSignature(stagedPath, extension);
  } catch (error) {
    throw new ProviderStageError(error instanceof Error ? error.message : String(error), stagedPath);
  }
}

/**
 * Extracts a git blob object ID from an ETag header when the header value is
 * a bare (optionally quoted/weak) 40-character SHA-1 hex string. Returns
 * `null` whenever the header is absent or does not look like an object ID so
 * callers never fabricate provenance that was not actually present.
 */
function extractGitObjectId(response: Response): string | null {
  const etag = response.headers.get("etag");
  if (!etag) {
    return null;
  }
  const stripped = etag.replace(/^W\//, "").replace(/^"|"$/g, "");
  return GIT_OBJECT_ID_PATTERN.test(stripped) ? stripped.toLowerCase() : null;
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
    private readonly policy: ProviderPolicy,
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

    const url = this.buildItemsUrl(locator);
    const originalLocator = this.buildOriginalLocator(locator);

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
        canonicalLocator: url.toString(),
        stagedPath,
        title: path.basename(locator.path),
        extension,
        mimeType,
        byteSize: bytesWritten,
        rawSha256: sha256,
        providerItemId: response.headers.get("x-vss-e2eid"),
        repository: locator.repository,
        refOrCommit: locator.ref,
        gitObjectId: extractGitObjectId(response),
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

  private buildItemsUrl(locator: AzureDevOpsSourceLocator): URL {
    const organization = encodeURIComponent(locator.organization);
    const project = encodeURIComponent(locator.project);
    const repository = encodeURIComponent(locator.repository);
    const url = new URL(
      `https://dev.azure.com/${organization}/${project}/_apis/git/repositories/${repository}/items`,
    );
    url.searchParams.set("path", locator.path);
    url.searchParams.set("download", "true");
    url.searchParams.set("includeContentMetadata", "true");
    url.searchParams.set("versionDescriptor.version", locator.ref.replace(/^refs\/heads\//, ""));
    url.searchParams.set("versionDescriptor.versionType", "branch");
    url.searchParams.set("api-version", "7.1");
    return url;
  }

  private buildOriginalLocator(locator: AzureDevOpsSourceLocator): string {
    return `${locator.kind}://${locator.organization}/${locator.project}/${locator.repository}${locator.path}@${locator.ref}`;
  }
}
