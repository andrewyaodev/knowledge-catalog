import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { KnowledgeSource, SourceFile } from "./contracts.js";

export function normalizeRelativePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  if (
    normalized.length === 0 ||
    path.isAbsolute(relativePath) ||
    segments.some((segment) => segment === ".." || segment === ".") ||
    /^[a-z]:/i.test(normalized)
  ) {
    throw new Error(`Invalid relative source path: ${relativePath}`);
  }
  return segments.join("/");
}

export function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Deterministic, environment-independent string comparator for stable
 * ordering (file listing, issue sorting). `String.prototype.localeCompare`
 * without an explicit locale argument uses the host's default locale and
 * collation, which can differ across machines, Node builds, and available
 * ICU data -- the same two strings can sort differently on different
 * environments. Comparing raw UTF-16 code units instead is fully
 * deterministic everywhere.
 */
export function compareOrdinal(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

export class LocalKnowledgeSource implements KnowledgeSource {
  private readonly resolvedRoot: string;

  public constructor(
    root: string,
    private readonly sourceRef = "local-working-tree",
  ) {
    this.resolvedRoot = path.resolve(root);
  }

  public async getFile(relativePath: string): Promise<SourceFile> {
    const normalized = normalizeRelativePath(relativePath);
    const absolutePath = this.resolveWithinRoot(normalized);
    const content = await readFile(absolutePath, "utf8");
    return {
      content,
      metadata: {
        sourceKind: "local",
        sourcePath: normalized,
        sourceRefOrCommit: this.sourceRef,
        contentHash: sha256(content),
      },
    };
  }

  public async listFiles(relativePath: string): Promise<string[]> {
    const normalized = normalizeRelativePath(relativePath);
    const root = this.resolveWithinRoot(normalized);
    const files: string[] = [];

    const visit = async (directory: string): Promise<void> => {
      const entries = await readdir(directory, { withFileTypes: true });
      for (const entry of entries.sort((left, right) => compareOrdinal(left.name, right.name))) {
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(absolute);
        } else if (entry.isFile()) {
          files.push(path.relative(this.resolvedRoot, absolute).replace(/\\/g, "/"));
        }
      }
    };

    await visit(root);
    return files;
  }

  private resolveWithinRoot(relativePath: string): string {
    const resolved = path.resolve(this.resolvedRoot, relativePath);
    const boundary = `${this.resolvedRoot}${path.sep}`;
    if (resolved !== this.resolvedRoot && !resolved.startsWith(boundary)) {
      throw new Error(`Source path escapes the configured root: ${relativePath}`);
    }
    return resolved;
  }
}

interface CacheEntry<T> {
  promise: Promise<T>;
  storedAt: number;
}

export class CachingKnowledgeSource implements KnowledgeSource {
  private readonly files = new Map<string, CacheEntry<SourceFile>>();
  private readonly listings = new Map<string, CacheEntry<string[]>>();

  public constructor(
    private readonly inner: KnowledgeSource,
    private readonly ttlMs = 5 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  public async getFile(relativePath: string): Promise<SourceFile> {
    return this.readThrough(this.files, normalizeRelativePath(relativePath), () =>
      this.inner.getFile(relativePath),
    );
  }

  public async listFiles(relativePath: string): Promise<string[]> {
    return this.readThrough(this.listings, normalizeRelativePath(relativePath), () =>
      this.inner.listFiles(relativePath),
    );
  }

  private async readThrough<T>(
    cache: Map<string, CacheEntry<T>>,
    key: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const cached = cache.get(key);
    if (cached && this.ttlMs > 0 && this.now() - cached.storedAt < this.ttlMs) {
      return cached.promise;
    }

    const entry: CacheEntry<T> = { promise: load(), storedAt: this.now() };
    cache.set(key, entry);
    try {
      return await entry.promise;
    } catch (error) {
      if (cache.get(key) === entry) {
        cache.delete(key);
      }
      throw error;
    }
  }
}
