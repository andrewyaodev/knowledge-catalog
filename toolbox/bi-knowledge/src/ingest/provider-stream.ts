import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { once } from "node:events";
import { finished } from "node:stream/promises";
import path from "node:path";

import { verifySupportedSignature, type SupportedMimeType } from "./signatures.js";

/**
 * Shared streaming/hashing/quarantine primitives used by every ingest
 * provider (`LocalIngestProvider`, `HttpIngestProvider`,
 * `AzureDevOpsIngestProvider`). This module is intentionally NOT re-exported
 * from `src/index.ts`: it is an internal implementation detail of the
 * `ingest` package, not part of the public MCP surface.
 */

export class ProviderStageError extends Error {
  public constructor(
    message: string,
    public readonly retainedInputPath: string | null,
  ) {
    super(message);
  }
}

export interface StreamResult {
  bytesWritten: number;
  sha256: string;
}

/**
 * Races `promise` against `signal`'s `"abort"` event, rejecting immediately
 * once the signal fires even if `promise` itself never settles. Merely
 * checking `signal.aborted` after the fact would not help a `promise` that
 * never resolves at all (a stalled source read, or a destination write
 * stream whose backpressure never drains) -- the abort listener is what
 * forces the race to settle on a genuinely stuck operation. The listener is
 * always removed once either side settles, regardless of which one wins.
 */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) {
    return promise;
  }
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

/**
 * Awaits `iterator.next()` but rejects immediately once `signal` aborts, even
 * if the iterator itself never settles -- see `raceAbort` for why.
 */
export function nextOrAbort<T>(
  iterator: AsyncIterator<T>,
  signal: AbortSignal | undefined,
): Promise<IteratorResult<T>> {
  return raceAbort(iterator.next(), signal);
}

/**
 * Streams `source` to `destinationPath`, hashing bytes as they arrive and
 * failing closed the instant the running total exceeds `maxBytes`. On any
 * failure the partially-written destination file is removed so incomplete
 * transfers never linger on disk; callers decide separately whether a
 * *complete* transfer that later fails format validation should be retained.
 *
 * When `signal` is provided, both the source's iteration *and* the
 * destination write stream's backpressure (`drain`) wait are raced against
 * it, so a source that stalls (never yields its next chunk) or a
 * destination that stalls (never drains, e.g. a slow/stuck disk) are both
 * force-rejected the instant the signal aborts, rather than hanging until
 * the stalled side decides to honor the abort itself.
 */
export async function stageBytesToFile(
  source: AsyncIterable<Uint8Array>,
  destinationPath: string,
  maxBytes: number,
  signal?: AbortSignal,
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
export async function verifyOrRetain(
  stagedPath: string,
  extension: string,
): Promise<SupportedMimeType> {
  try {
    return await verifySupportedSignature(stagedPath, extension);
  } catch (error) {
    throw new ProviderStageError(error instanceof Error ? error.message : String(error), stagedPath);
  }
}
