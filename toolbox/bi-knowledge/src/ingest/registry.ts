import { createReadStream } from "node:fs";
import { mkdir, open, access } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";

import { registryEventSchema, type RegistryEvent } from "./contracts.js";

type AppendHandle = {
  write(text: string): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
};

type JsonlIngestRegistryIo = {
  openAppend(filePath: string): Promise<AppendHandle>;
};

const defaultJsonlIngestRegistryIo: JsonlIngestRegistryIo = Object.freeze({
  async openAppend(filePath: string): Promise<AppendHandle> {
    const handle = await open(filePath, "a");
    return {
      async write(text: string): Promise<void> {
        await handle.write(text, undefined, "utf8");
      },
      async sync(): Promise<void> {
        await handle.sync();
      },
      async close(): Promise<void> {
        await handle.close();
      },
    };
  },
});

export class JsonlIngestRegistry {
  static async open(filePath: string, io: JsonlIngestRegistryIo = defaultJsonlIngestRegistryIo): Promise<JsonlIngestRegistry> {
    await mkdir(path.dirname(filePath), { recursive: true });
    const registry = new JsonlIngestRegistry(filePath, io);

    try {
      await access(filePath);
    } catch {
      return registry;
    }

    const reader = createInterface({
      input: createReadStream(filePath, { encoding: "utf8" }),
      crlfDelay: Infinity,
    });

    try {
      for await (const line of reader) {
        if (!line.trim()) {
          continue;
        }

        registry.addEvent(registryEventSchema.parse(JSON.parse(line)));
      }
    } finally {
      reader.close();
    }

    return registry;
  }

  private readonly events: RegistryEvent[] = [];
  private readonly eventsBySourceId = new Map<string, RegistryEvent[]>();
  private readonly eventsBySourceVersionId = new Map<string, RegistryEvent[]>();
  private readonly eventsByCanonicalLocator = new Map<string, RegistryEvent[]>();

  private constructor(private readonly filePath: string, private readonly io: JsonlIngestRegistryIo) {}

  async append(event: RegistryEvent): Promise<void> {
    const validated = registryEventSchema.parse(event);
    const handle = await this.io.openAppend(this.filePath);

    try {
      await handle.write(`${JSON.stringify(validated)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }

    this.addEvent(validated);
  }

  findExact(canonicalLocator: string, rawSha256: string): RegistryEvent | undefined {
    const bucket = this.eventsByCanonicalLocator.get(canonicalLocator);
    return bucket?.find((event) => event.detail.raw_sha256 === rawSha256);
  }

  eventsForSource(sourceId: string): readonly RegistryEvent[] {
    return this.eventsBySourceId.get(sourceId)?.slice() ?? [];
  }

  /**
   * All events recorded for the exact source version `sourceVersionId`, in
   * append order, regardless of which source id recorded them. Unlike
   * {@link eventsForSource}, this needs no source id up front -- useful for
   * callers such as `ingest-validate`'s evidence-graph validator that only
   * have a bare source version id in hand (for example from a promotion
   * review's `source_version_ids`) and must replay that version's full
   * history to check it.
   */
  eventsForSourceVersion(sourceVersionId: string): readonly RegistryEvent[] {
    return this.eventsBySourceVersionId.get(sourceVersionId)?.slice() ?? [];
  }

  allEvents(): readonly RegistryEvent[] {
    return this.events.slice();
  }

  private addEvent(event: RegistryEvent): void {
    this.events.push(event);
    this.pushIndex(this.eventsBySourceId, event.source_id, event);
    this.pushIndex(this.eventsBySourceVersionId, event.source_version_id, event);

    const canonicalLocator = extractCanonicalLocator(event);
    if (canonicalLocator) {
      this.pushIndex(this.eventsByCanonicalLocator, canonicalLocator, event);
    }
  }

  private pushIndex(index: Map<string, RegistryEvent[]>, key: string, event: RegistryEvent): void {
    const bucket = index.get(key);
    if (bucket) {
      bucket.push(event);
      return;
    }

    index.set(key, [event]);
  }
}

function extractCanonicalLocator(event: RegistryEvent): string {
  const value = event.detail.canonical_locator;
  return typeof value === "string" ? value : "";
}
