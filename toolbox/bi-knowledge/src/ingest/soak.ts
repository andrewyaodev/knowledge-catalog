import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { parse as parseYaml } from "yaml";

import { IngestBatchCoordinator, type ConversionRequest } from "./batch.js";
import {
  finalizeConversionSubmission,
  type FinalizeConversionProviderMetadata,
  type FinalizeConversionSourceMetadata,
} from "./conversion.js";
import {
  MAX_BATCH_FILES,
  type ConversionSubmission,
  type RegistryEvent,
  type SourceLocator,
  type SourceStatus,
} from "./contracts.js";
import { analyzeDuplicates, type DuplicateFingerprint } from "./duplicates.js";
import { JsonlIngestRegistry } from "./registry.js";
import {
  SOAK_IMAGE_SCENARIOS,
  SOAK_PARAGRAPHS,
  SOAK_SYNONYM_GROUPS,
  SOAK_TITLES,
  type SoakImageScenario,
} from "./soak-fixtures.js";

const execFileAsync = promisify(execFile);

/**
 * Matches `cli.ts`'s `DEFAULT_MAX_SIMHASH_DISTANCE`: the maximum SimHash
 * Hamming distance `analyzeDuplicates` will still treat as an advisory
 * `possible-duplicate` candidate. Kept as an independent constant (rather
 * than importing `cli.ts`, which is an entry point, not a library module)
 * so the soak harness never depends on the CLI wiring.
 */
const DEFAULT_MAX_SIMHASH_DISTANCE = 8;

/**
 * A fixed default seed so `generateSoakCorpus` is byte-for-byte reproducible
 * across machines and runs when a caller does not supply their own seed.
 * The specific value carries no meaning; it only needs to be stable.
 */
export const DEFAULT_SOAK_SEED = 20_240_615;

/**
 * Floor applied to the computed per-file byte target so that even a very
 * large `files` count against a modest `bytes` budget never produces
 * degenerate zero- or near-zero-byte fixtures. Also large enough that a
 * text file's real (non-sparse) header alone satisfies the ingest
 * pipeline's UTF-8 signature-prefix check (see `buildTextHeader`).
 */
export const MIN_FILE_BYTES = 4096;

/** Number of bytes `signatures.ts` reads from the start of a file to determine its MIME signature. */
const SIGNATURE_PREFIX_BYTES = 4096;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

// ---------------------------------------------------------------------------
// Deterministic PRNG
// ---------------------------------------------------------------------------

/** A small, fast, deterministic PRNG (mulberry32). Same seed always produces the same sequence. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickIndex(rng: () => number, length: number): number {
  return Math.min(length - 1, Math.floor(rng() * length));
}

// ---------------------------------------------------------------------------
// Sparse file writer
// ---------------------------------------------------------------------------

/**
 * Best-effort request that Windows/NTFS treat `filePath` as a sparse file,
 * so that growing it past its written header via `truncate` does not
 * physically allocate the full logical size on disk. Silently ignored on
 * failure (missing `fsutil`, unsupported filesystem, insufficient
 * permission, non-Windows platform): sparse allocation is a disk-economy
 * optimization, never a correctness requirement, since every consumer in
 * this pipeline only ever reads a bounded prefix or the file's reported
 * `stat().size`, never assumes the file is physically sparse.
 */
async function tryMarkSparse(filePath: string): Promise<void> {
  if (process.platform !== "win32") {
    return;
  }
  try {
    await execFileAsync("fsutil", ["sparse", "setflag", filePath]);
  } catch {
    // Best-effort only; a non-sparse file is still logically correct.
  }
}

/**
 * Writes a file whose first bytes are real, meaningful content (`header`)
 * and whose remaining bytes (if `targetBytes > header.length`) are grown
 * via `truncate` rather than actually written, so a 2MB or 200MB logical
 * fixture never requires materializing that many real bytes on disk.
 *
 * `header` must be at least as large as whatever prefix downstream code
 * inspects (`signatures.ts` reads `SIGNATURE_PREFIX_BYTES` bytes to decide
 * a file's MIME type) so that inspection never touches the sparse tail.
 */
async function writeSparseFile(filePath: string, header: Buffer, targetBytes: number): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });

  if (targetBytes <= header.length) {
    await writeFile(filePath, header.subarray(0, targetBytes));
    return;
  }

  await writeFile(filePath, header);
  await tryMarkSparse(filePath);

  const handle = await open(filePath, "r+");
  try {
    await handle.truncate(targetBytes);
  } finally {
    await handle.close();
  }
}

/**
 * Real (non-sparse) UTF-8 text at least `SIGNATURE_PREFIX_BYTES` long, with
 * no NUL bytes, so `signatures.ts`'s text/markdown signature check (which
 * requires the *entire* inspected prefix to decode as valid UTF-8) always
 * passes regardless of how far past the header the file is later grown.
 */
function buildTextHeader(token: string): Buffer {
  const marker = `soak-corpus-marker:${token}\n`;
  const fillerLine = "soak corpus filler text for staged byte-size simulation. ";
  let text = marker;
  while (Buffer.byteLength(text, "utf8") < SIGNATURE_PREFIX_BYTES) {
    text += fillerLine;
  }
  return Buffer.from(text, "utf8");
}

/** Real magic bytes plus a short ASCII marker; images only need their first few bytes verified. */
function buildImageHeader(extension: ".png" | ".jpg", token: string): Buffer {
  const magic = extension === ".png" ? PNG_MAGIC : JPEG_MAGIC;
  const marker = Buffer.from(`soak-corpus-image-marker:${token}`, "ascii");
  return Buffer.concat([magic, marker]);
}

// ---------------------------------------------------------------------------
// Content builders
// ---------------------------------------------------------------------------

const ENTROPY_WORD_POOL: readonly string[] = SOAK_SYNONYM_GROUPS.flat();

/**
 * A per-file paragraph built from a unique literal token plus ~90 words
 * drawn (with repetition) from a shared pool via the seeded PRNG. Because
 * `simHash64` votes per token *occurrence* (not per unique token), this
 * keeps unrelated unique files from accidentally landing within the
 * near-duplicate SimHash distance threshold of one another, while the
 * literal token guarantees no two unique files are byte-identical either.
 */
function buildEntropyParagraph(rng: () => number, uniqueToken: string): string {
  const words: string[] = [];
  for (let i = 0; i < 90; i += 1) {
    words.push(ENTROPY_WORD_POOL[pickIndex(rng, ENTROPY_WORD_POOL.length)]!);
  }
  return `Entropy marker ${uniqueToken}. ${words.join(" ")}.`;
}

interface BuiltTextContent {
  readonly markdown: string;
  readonly summary: string;
}

function buildUniqueTextContent(index: number, rng: () => number): BuiltTextContent {
  const title = SOAK_TITLES[index % SOAK_TITLES.length]!;
  const paragraph = SOAK_PARAGRAPHS[index % SOAK_PARAGRAPHS.length]!;
  const entropy = buildEntropyParagraph(rng, `unique-${index}`);
  return {
    markdown: `# ${title}\n\n${paragraph}\n\n${entropy}\n`,
    summary:
      `Synthetic soak corpus entry ${index}: a unique document covering ${title.toLowerCase()} ` +
      "with deterministic filler content for reproducible pressure testing.",
  };
}

function buildExactDuplicateContent(pair: number, rng: () => number): BuiltTextContent {
  const title = SOAK_TITLES[pair % SOAK_TITLES.length]!;
  const paragraph = SOAK_PARAGRAPHS[(pair + 3) % SOAK_PARAGRAPHS.length]!;
  const entropy = buildEntropyParagraph(rng, `exact-${pair}`);
  return {
    markdown: `# ${title}\n\n${paragraph}\n\n${entropy}\n`,
    summary:
      `Synthetic soak corpus entry: exact-duplicate fixture pair ${pair}, used to prove one ` +
      "hundred percent exact-duplicate detection during reproducible pressure testing.",
  };
}

function buildNearDuplicateContent(pair: number, variant: 0 | 1): BuiltTextContent {
  const title = SOAK_TITLES[(pair + 5) % SOAK_TITLES.length]!;
  const paragraphA = SOAK_PARAGRAPHS[pair % SOAK_PARAGRAPHS.length]!;
  const paragraphB = SOAK_PARAGRAPHS[(pair + 7) % SOAK_PARAGRAPHS.length]!;
  const synonymGroup = SOAK_SYNONYM_GROUPS[pair % SOAK_SYNONYM_GROUPS.length]!;
  const swapWord = synonymGroup[variant]!;
  const sentence = `The near duplicate marker word for this revision is ${swapWord}.`;
  return {
    markdown: `# ${title}\n\n${paragraphA}\n\n${paragraphB}\n\n${sentence}\n`,
    summary:
      `Synthetic soak corpus entry: near-duplicate fixture pair ${pair} variant ${variant}, ` +
      "differing by exactly one synonym-swapped word to exercise near-duplicate candidate " +
      "recall during reproducible pressure testing.",
  };
}

interface BuiltImageContent extends BuiltTextContent {
  readonly uncertainties: string[];
  readonly imageAnalysis: NonNullable<ConversionSubmission["image_analysis"]>;
}

function buildImageContent(scenario: SoakImageScenario, index: number): BuiltImageContent {
  const visibleTextSection =
    scenario.visibleText.length > 0
      ? scenario.visibleText.map((line) => `- ${line}`).join("\n")
      : "- (no visible text detected)";
  const markdown =
    `# Image Conversion ${index}: ${scenario.kind}\n\n` +
    `## Visible text\n\n${visibleTextSection}\n\n` +
    `## Narrative\n\n${scenario.narrative}\n`;
  const summary =
    `Synthetic soak corpus image entry ${index} (${scenario.kind}): deterministic recorded ` +
    "evidence exercising image conversion validation during reproducible pressure testing.";
  const uncertainties = scenario.uncertainty ? [scenario.uncertainty] : [];
  const imageAnalysis: NonNullable<ConversionSubmission["image_analysis"]> = {
    visible_text: [...scenario.visibleText],
    nodes: [...scenario.nodes],
    connections: scenario.connections.map((connection) => ({
      from: connection.from,
      to: connection.to,
      label: connection.label,
    })),
    groups: scenario.groups.map((group) => ({ name: group.name, members: [...group.members] })),
  };
  return { markdown, summary, uncertainties, imageAnalysis };
}

// ---------------------------------------------------------------------------
// Corpus generation
// ---------------------------------------------------------------------------

export type SoakFileRole = "unique" | "exact-duplicate" | "near-duplicate" | "image";

export interface SoakCorpusFile {
  readonly index: number;
  readonly path: string;
  readonly role: SoakFileRole;
  readonly pairKey: string | null;
  readonly markdown: string;
  readonly submissionSummary: string;
  readonly submissionWarnings: readonly string[];
  readonly submissionUncertainties: readonly string[];
  readonly submissionImageAnalysis: ConversionSubmission["image_analysis"];
}

export interface SoakCorpusComposition {
  readonly totalFiles: number;
  readonly uniqueFiles: number;
  readonly imageFiles: number;
  readonly exactDuplicatePairs: number;
  readonly nearDuplicatePairs: number;
  readonly targetBytesPerFile: number;
  readonly totalLogicalBytes: number;
  readonly seed: number;
}

export interface SoakCorpus {
  readonly root: string;
  readonly corpusDir: string;
  readonly registryPath: string;
  readonly files: readonly SoakCorpusFile[];
  readonly composition: SoakCorpusComposition;
}

export interface GenerateSoakCorpusOptions {
  readonly files: number;
  readonly bytes: number;
  readonly images: number;
  readonly exactDuplicates: number;
  readonly nearDuplicates: number;
  readonly seed?: number;
}

/**
 * Materializes a deterministic synthetic corpus of sparse local files plus
 * their in-memory expected markdown/submission metadata, without ever
 * writing anywhere close to `bytes` worth of real disk: every file's first
 * few kilobytes are real (enough to satisfy the ingest pipeline's
 * signature and UTF-8 checks), and the rest of its logical size is a
 * sparse (hole-punched, best-effort) tail produced via `truncate`.
 *
 * `exactDuplicates` and `nearDuplicates` are *pair* counts (each occupies
 * two files). `images` is a plain file count. The remainder of `files` is
 * filled with unique text files. Throws if the composition overflows
 * `files`.
 */
export async function generateSoakCorpus(
  root: string,
  options: GenerateSoakCorpusOptions,
): Promise<SoakCorpus> {
  const { files, bytes, images, exactDuplicates, nearDuplicates } = options;
  const seed = options.seed ?? DEFAULT_SOAK_SEED;

  if (!Number.isInteger(files) || files <= 0) {
    throw new Error("options.files must be a positive integer");
  }
  if (!Number.isInteger(bytes) || bytes <= 0) {
    throw new Error("options.bytes must be a positive integer");
  }

  const exactFilesCount = exactDuplicates * 2;
  const nearFilesCount = nearDuplicates * 2;
  const uniqueFiles = files - images - exactFilesCount - nearFilesCount;
  if (uniqueFiles < 0) {
    throw new Error(
      `Corpus composition overflows options.files (${files}): images=${images}, ` +
        `exactDuplicates*2=${exactFilesCount}, nearDuplicates*2=${nearFilesCount}`,
    );
  }

  const targetBytesPerFile = Math.max(Math.floor(bytes / files), MIN_FILE_BYTES);
  const rng = mulberry32(seed);

  const corpusDir = path.join(root, "corpus-input");
  await mkdir(corpusDir, { recursive: true });

  const soakFiles: SoakCorpusFile[] = [];
  let fileIndex = 0;

  for (let i = 0; i < uniqueFiles; i += 1) {
    const built = buildUniqueTextContent(fileIndex, rng);
    const filePath = path.join(corpusDir, `unique-${String(fileIndex).padStart(5, "0")}.txt`);
    await writeSparseFile(filePath, buildTextHeader(`unique-${fileIndex}`), targetBytesPerFile);
    soakFiles.push({
      index: fileIndex,
      path: filePath,
      role: "unique",
      pairKey: null,
      markdown: built.markdown,
      submissionSummary: built.summary,
      submissionWarnings: [],
      submissionUncertainties: [],
      submissionImageAnalysis: null,
    });
    fileIndex += 1;
  }

  for (let pair = 0; pair < exactDuplicates; pair += 1) {
    const built = buildExactDuplicateContent(pair, rng);
    const header = buildTextHeader(`exact-${pair}`);
    const pairKey = `exact-${pair}`;
    for (let member = 0; member < 2; member += 1) {
      const filePath = path.join(corpusDir, `exact-${String(pair).padStart(4, "0")}-${member}.txt`);
      await writeSparseFile(filePath, header, targetBytesPerFile);
      soakFiles.push({
        index: fileIndex,
        path: filePath,
        role: "exact-duplicate",
        pairKey,
        markdown: built.markdown,
        submissionSummary: built.summary,
        submissionWarnings: [],
        submissionUncertainties: [],
        submissionImageAnalysis: null,
      });
      fileIndex += 1;
    }
  }

  for (let pair = 0; pair < nearDuplicates; pair += 1) {
    const pairKey = `near-${pair}`;
    for (const variant of [0, 1] as const) {
      const built = buildNearDuplicateContent(pair, variant);
      const filePath = path.join(corpusDir, `near-${String(pair).padStart(4, "0")}-${variant}.txt`);
      await writeSparseFile(filePath, buildTextHeader(`near-${pair}-${variant}`), targetBytesPerFile);
      soakFiles.push({
        index: fileIndex,
        path: filePath,
        role: "near-duplicate",
        pairKey,
        markdown: built.markdown,
        submissionSummary: built.summary,
        submissionWarnings: [],
        submissionUncertainties: [],
        submissionImageAnalysis: null,
      });
      fileIndex += 1;
    }
  }

  for (let i = 0; i < images; i += 1) {
    const scenario = SOAK_IMAGE_SCENARIOS[i % SOAK_IMAGE_SCENARIOS.length]!;
    const extension = i % 2 === 0 ? ".png" : ".jpg";
    const built = buildImageContent(scenario, i);
    const filePath = path.join(corpusDir, `image-${String(i).padStart(5, "0")}${extension}`);
    await writeSparseFile(filePath, buildImageHeader(extension, `image-${i}`), targetBytesPerFile);
    soakFiles.push({
      index: fileIndex,
      path: filePath,
      role: "image",
      pairKey: null,
      markdown: built.markdown,
      submissionSummary: built.summary,
      submissionWarnings: [],
      submissionUncertainties: built.uncertainties,
      submissionImageAnalysis: built.imageAnalysis,
    });
    fileIndex += 1;
  }

  return {
    root,
    corpusDir,
    registryPath: path.join(root, "ingest-registry.jsonl"),
    files: soakFiles,
    composition: {
      totalFiles: soakFiles.length,
      uniqueFiles,
      imageFiles: images,
      exactDuplicatePairs: exactDuplicates,
      nearDuplicatePairs: nearDuplicates,
      targetBytesPerFile,
      totalLogicalBytes: soakFiles.length * targetBytesPerFile,
      seed,
    },
  };
}

// ---------------------------------------------------------------------------
// Registry/manifest helpers mirroring cli.ts's proven reference patterns
// ---------------------------------------------------------------------------

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function latestStatusForVersion(registry: JsonlIngestRegistry, sourceVersionId: string): SourceStatus | null {
  const events = registry.eventsForSourceVersion(sourceVersionId);
  const last = events.at(-1);
  return last ? last.to_status : null;
}

function findRegistryEventForVersion(
  registry: JsonlIngestRegistry,
  sourceVersionId: string,
  toStatus: SourceStatus,
): RegistryEvent | undefined {
  return registry.eventsForSourceVersion(sourceVersionId).find((event) => event.to_status === toStatus);
}

const KNOWN_PROVIDER_KINDS: ReadonlySet<string> = new Set([
  "local",
  "https",
  "azure_devops_git",
  "azure_devops_wiki",
]);

function resolveProviderKind(detail: Record<string, unknown>): SourceLocator["kind"] {
  const kind = detail.provider_kind;
  if (kind === undefined) {
    return "local";
  }
  if (typeof kind === "string" && KNOWN_PROVIDER_KINDS.has(kind)) {
    return kind as SourceLocator["kind"];
  }
  throw new Error(`Unrecognized provider_kind in registry detail: ${String(kind)}`);
}

/**
 * Rebuilds the envelope metadata `finalizeConversionSubmission` needs from
 * nothing but the durable `fingerprinted` registry event for a source
 * version -- mirrors `cli.ts`'s `buildFinalizeMetadata`, which is exactly
 * what lets an interrupted-and-resumed soak run finalize a source version
 * without ever needing to re-run `prepare` (which would mint a brand new
 * identity for it) or keep any in-memory state across the simulated
 * process restart.
 */
function buildFinalizeMetadataFromRegistry(
  registry: JsonlIngestRegistry,
  sourceVersionId: string,
): { provider: FinalizeConversionProviderMetadata; source: FinalizeConversionSourceMetadata } {
  const fingerprinted = findRegistryEventForVersion(registry, sourceVersionId, "fingerprinted");
  if (!fingerprinted) {
    throw new Error(`Registry has no fingerprinted evidence for source version "${sourceVersionId}"`);
  }
  const detail = fingerprinted.detail;
  const canonicalLocator = stringOrNull(detail.canonical_locator) ?? "";

  const provider: FinalizeConversionProviderMetadata = {
    kind: resolveProviderKind(detail),
    originalLocator: stringOrNull(detail.original_locator) ?? canonicalLocator,
    canonicalLocator,
    providerItemId: stringOrNull(detail.provider_item_id),
    repository: stringOrNull(detail.repository),
    refOrCommit: stringOrNull(detail.ref_or_commit),
    gitObjectId: stringOrNull(detail.git_object_id),
    etag: stringOrNull(detail.etag),
    lastModified: stringOrNull(detail.last_modified),
  };

  const source: FinalizeConversionSourceMetadata = {
    title: path.basename(canonicalLocator),
    mimeType: stringOrNull(detail.mime_type) ?? "text/plain",
    extension: stringOrNull(detail.extension) ?? path.extname(canonicalLocator),
    byteSize: typeof detail.byte_size === "number" ? detail.byte_size : 0,
    sourceDate: stringOrNull(detail.source_date),
    retrievedAt: new Date().toISOString(),
    rawSha256: stringOrNull(detail.raw_sha256) ?? "",
  };

  return { provider, source };
}

async function findFilesNamed(root: string, fileName: string): Promise<string[]> {
  const results: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(entryPath);
      } else if (entry.isFile() && entry.name === fileName) {
        results.push(entryPath);
      }
    }
  }

  await walk(root);
  return results;
}

interface DurableManifestRequestEntry {
  readonly source_id: string;
  readonly source_version_id: string;
  readonly staged_path: string;
  readonly envelope_path: string;
  readonly requested_format: string;
}

interface DurableManifestDocument {
  readonly ingest_id: string;
  readonly requests: readonly DurableManifestRequestEntry[];
}

/**
 * Scans every durable `manifest.yaml` under `workspace/ingest/batches` for a
 * `ConversionRequest` matching `sourceVersionId` -- mirrors `cli.ts`'s
 * `findDurableConversionRequest`, the mechanism a resumed process uses to
 * recover a `prepare()`-minted request it never held in memory.
 */
async function findDurableConversionRequest(
  workspace: string,
  sourceVersionId: string,
): Promise<ConversionRequest | null> {
  const manifestPaths = await findFilesNamed(path.join(workspace, "ingest", "batches"), "manifest.yaml");
  for (const manifestPath of manifestPaths) {
    const raw = await readFile(manifestPath, "utf8");
    const document = parseYaml(raw) as DurableManifestDocument;
    const entry = document.requests.find((candidate) => candidate.source_version_id === sourceVersionId);
    if (entry) {
      return {
        ingestId: document.ingest_id,
        sourceId: entry.source_id,
        sourceVersionId: entry.source_version_id,
        stagedPath: entry.staged_path,
        envelopePath: entry.envelope_path,
        requestedFormat: entry.requested_format,
      };
    }
  }
  return null;
}

/** Every `(sourceId, sourceVersionId)` whose latest recorded status is `fingerprinted` -- i.e. staged but never finalized. */
function findPendingFingerprintedVersions(
  registry: JsonlIngestRegistry,
): Array<{ sourceId: string; sourceVersionId: string }> {
  const seen = new Set<string>();
  const pending: Array<{ sourceId: string; sourceVersionId: string }> = [];
  for (const event of registry.allEvents()) {
    if (seen.has(event.source_version_id)) {
      continue;
    }
    seen.add(event.source_version_id);
    if (latestStatusForVersion(registry, event.source_version_id) === "fingerprinted") {
      pending.push({ sourceId: event.source_id, sourceVersionId: event.source_version_id });
    }
  }
  return pending;
}

// ---------------------------------------------------------------------------
// Soak run
// ---------------------------------------------------------------------------

export interface RunIngestSoakOptions {
  readonly batchSize: number;
  readonly interruptAfterSources?: number;
  readonly resume?: boolean;
  readonly maxSimHashDistance?: number;
}

export interface SoakDuplicateGate {
  readonly expected: number;
  readonly observed: number;
  readonly recallRatio: number;
  readonly passed: boolean;
}

export interface SoakReport {
  readonly seed: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly elapsedMs: number;
  readonly peakRssBytes: number;
  readonly accountedSources: number;
  readonly convertedSources: number;
  readonly duplicateRegistryRecords: number;
  readonly resumed: boolean;
  readonly interruptedAfterSources: number | null;
  readonly composition: SoakCorpusComposition;
  readonly exactDuplicateGate: SoakDuplicateGate;
  readonly nearDuplicateGate: SoakDuplicateGate;
  readonly failures: ReadonlyArray<{ path: string; message: string }>;
  readonly artifacts: {
    readonly root: string;
    readonly corpusDir: string;
    readonly registryPath: string;
  };
}

interface ProcessedFingerprint {
  readonly sourceVersionId: string;
  readonly fingerprint: DuplicateFingerprint;
}

/**
 * Runs the full corpus produced by `generateSoakCorpus` through the real
 * ingest pipeline (`IngestBatchCoordinator.prepare` +
 * `finalizeConversionSubmission`), in batches no larger than
 * `MAX_BATCH_FILES`, then evaluates the exact- and near-duplicate
 * candidate-recall gates via `analyzeDuplicates` over the fingerprints
 * every finalized envelope actually produced.
 *
 * When `options.interruptAfterSources` is set, finalization stops as soon
 * as that many sources have been durably converted -- some sources from
 * the batch in flight at that moment are deliberately left staged at
 * `fingerprinted` and no further batches are prepared, simulating a
 * mid-run crash. When `options.resume` is also set, a *fresh*
 * `JsonlIngestRegistry` + `IngestBatchCoordinator` pair is opened against
 * the same durable state (simulating a new process), every pending
 * `fingerprinted` source version is recovered via its durable
 * `manifest.yaml` entry (never by re-calling `prepare`, which would mint a
 * new identity), finalized, and every remaining not-yet-prepared batch is
 * then processed normally.
 */
export async function runIngestSoak(
  corpus: SoakCorpus,
  options: RunIngestSoakOptions,
): Promise<SoakReport> {
  const startedAt = new Date().toISOString();
  const startHrTime = process.hrtime.bigint();

  let peakRssBytes = process.memoryUsage().rss;
  const sampleRss = (): void => {
    const rss = process.memoryUsage().rss;
    if (rss > peakRssBytes) {
      peakRssBytes = rss;
    }
  };

  const maxSimHashDistance = options.maxSimHashDistance ?? DEFAULT_MAX_SIMHASH_DISTANCE;
  const batchSize = Math.max(1, Math.min(options.batchSize, MAX_BATCH_FILES));
  const interruptAfterSources = options.interruptAfterSources ?? null;

  let registry = await JsonlIngestRegistry.open(corpus.registryPath);
  let coordinator = IngestBatchCoordinator.localOnly(corpus.root, registry);

  const fileByPath = new Map<string, SoakCorpusFile>();
  for (const file of corpus.files) {
    fileByPath.set(file.path, file);
  }

  const processedFingerprints: ProcessedFingerprint[] = [];
  const failures: Array<{ path: string; message: string }> = [];
  let finalizedCount = 0;

  async function processRequest(request: ConversionRequest, file: SoakCorpusFile): Promise<void> {
    const fromStatus = latestStatusForVersion(registry, request.sourceVersionId);
    if (fromStatus === null) {
      throw new Error(`Registry has no recorded status for source version "${request.sourceVersionId}"`);
    }
    if (fromStatus !== "converting") {
      await coordinator.markConverting({
        sourceId: request.sourceId,
        sourceVersionId: request.sourceVersionId,
        ingestId: request.ingestId,
        fromStatus,
      });
    }

    const metadata = buildFinalizeMetadataFromRegistry(registry, request.sourceVersionId);

    const submission: ConversionSubmission = {
      source_id: request.sourceId,
      source_version_id: request.sourceVersionId,
      copilot_product: "github-copilot",
      session_id: null,
      markdown_path: request.stagedPath,
      summary: file.submissionSummary,
      warnings: [...file.submissionWarnings],
      uncertainties: [...file.submissionUncertainties],
      image_analysis: file.submissionImageAnalysis,
    };

    const result = await finalizeConversionSubmission({
      root: corpus.root,
      coordinator,
      request,
      markdown: file.markdown,
      provider: metadata.provider,
      source: metadata.source,
      submission,
      conversionReport: { sourceVersionIds: [request.sourceVersionId] },
    });

    processedFingerprints.push({
      sourceVersionId: request.sourceVersionId,
      fingerprint: {
        sourceId: result.envelope.source_id,
        canonicalLocator: result.envelope.provider.canonical_locator,
        rawSha256: result.envelope.source.raw_sha256,
        normalizedTextSha256: result.envelope.conversion.normalized_text_sha256,
        simHash: result.envelope.conversion.near_duplicate_fingerprint,
      },
    });
    finalizedCount += 1;
    sampleRss();
  }

  async function processBatchRange(
    startIndex: number,
    endIndexExclusive: number,
    respectInterrupt: boolean,
  ): Promise<"completed" | "interrupted"> {
    const batchFiles = corpus.files.slice(startIndex, endIndexExclusive);
    if (batchFiles.length === 0) {
      return "completed";
    }

    const batchInput = {
      schema_version: "1.0" as const,
      ingest_id: `ingest:${randomUUID()}`,
      created_at: new Date().toISOString(),
      sources: batchFiles.map((file) => ({ locator: { kind: "local" as const, path: file.path } })),
    };

    const prepared = await coordinator.prepare(batchInput);
    for (const failure of prepared.failures) {
      failures.push({ path: failure.retainedInputPath, message: failure.message });
    }
    if (prepared.requests.length !== batchFiles.length) {
      throw new Error(
        `Prepared ${prepared.requests.length} requests for ${batchFiles.length} staged sources ` +
          `(reused=${prepared.reused.length}, failures=${prepared.failures.length}); the soak ` +
          "corpus is expected to stage cleanly with no failures or reuse",
      );
    }

    for (let i = 0; i < prepared.requests.length; i += 1) {
      if (respectInterrupt && interruptAfterSources !== null && finalizedCount >= interruptAfterSources) {
        return "interrupted";
      }
      await processRequest(prepared.requests[i]!, batchFiles[i]!);
    }
    sampleRss();
    return "completed";
  }

  let resumed = false;
  let interruptedAfterSources: number | null = null;
  let nextBatchStart = 0;

  for (; nextBatchStart < corpus.files.length; nextBatchStart += batchSize) {
    const endIndex = Math.min(nextBatchStart + batchSize, corpus.files.length);
    const outcome = await processBatchRange(nextBatchStart, endIndex, true);
    if (outcome === "interrupted") {
      interruptedAfterSources = finalizedCount;
      nextBatchStart += batchSize;
      break;
    }
  }

  if (interruptedAfterSources !== null && options.resume) {
    resumed = true;

    // Simulate a fresh process re-attaching to durable state on disk: a
    // brand new registry/coordinator pair, no in-memory carryover.
    registry = await JsonlIngestRegistry.open(corpus.registryPath);
    coordinator = IngestBatchCoordinator.localOnly(corpus.root, registry);

    const pendingVersions = findPendingFingerprintedVersions(registry);
    for (const pending of pendingVersions) {
      const request = await findDurableConversionRequest(corpus.root, pending.sourceVersionId);
      if (!request) {
        throw new Error(
          `No durable manifest entry found for pending source version "${pending.sourceVersionId}"`,
        );
      }
      const fingerprintedEvent = findRegistryEventForVersion(
        registry,
        pending.sourceVersionId,
        "fingerprinted",
      );
      const canonicalLocator = fingerprintedEvent
        ? stringOrNull(fingerprintedEvent.detail.canonical_locator)
        : null;
      const file = canonicalLocator ? fileByPath.get(canonicalLocator) : undefined;
      if (!file) {
        throw new Error(
          `Could not correlate recovered source version "${pending.sourceVersionId}" back to a soak corpus file`,
        );
      }
      await processRequest(request, file);
    }

    for (; nextBatchStart < corpus.files.length; nextBatchStart += batchSize) {
      const endIndex = Math.min(nextBatchStart + batchSize, corpus.files.length);
      await processBatchRange(nextBatchStart, endIndex, false);
    }
  }

  const { exactDuplicateGate, nearDuplicateGate } = computeDuplicateGates(
    corpus,
    processedFingerprints,
    maxSimHashDistance,
  );

  // Computed once, from the final registry state, after every batch (and
  // any resume pass) has finished -- an authoritative count of genuinely
  // duplicated fingerprinted rows (the same canonical_locator + raw_sha256
  // recorded under more than one distinct source_version_id), never merely
  // `prepared.reused.length` (which counts something different: sources a
  // `prepare()` call recognized as already durably converted, and which
  // creates zero new registry rows in the first place -- it cannot stand in
  // for "did resume ever accidentally duplicate registry evidence").
  const duplicateRegistryRecords = countDuplicateFingerprintRegistryRows(registry);

  const finishedAt = new Date().toISOString();
  const elapsedMs = Number(process.hrtime.bigint() - startHrTime) / 1_000_000;

  return {
    seed: corpus.composition.seed,
    startedAt,
    finishedAt,
    elapsedMs,
    peakRssBytes,
    accountedSources: finalizedCount + failures.length,
    convertedSources: finalizedCount,
    duplicateRegistryRecords,
    resumed,
    interruptedAfterSources,
    composition: corpus.composition,
    exactDuplicateGate,
    nearDuplicateGate,
    failures,
    artifacts: {
      root: corpus.root,
      corpusDir: corpus.corpusDir,
      registryPath: corpus.registryPath,
    },
  };
}

/**
 * Counts genuinely duplicated `fingerprinted` registry rows: the same
 * `(canonical_locator, raw_sha256)` pair recorded under more than one
 * distinct `source_version_id`. Reaching `fingerprinted` a second time
 * under a brand-new id for a source that already has durable fingerprint
 * evidence would mean some caller (for example a buggy resume path)
 * re-staged and re-recorded a file `prepare()`'s own reuse detection
 * should have recognized as already tracked -- exactly the kind of
 * resume/idempotency defect this metric exists to catch. Every extra
 * `source_version_id` beyond the first sharing a given fingerprint counts
 * as one duplicate row.
 */
function countDuplicateFingerprintRegistryRows(registry: JsonlIngestRegistry): number {
  const sourceVersionIdsByFingerprint = new Map<string, Set<string>>();

  for (const event of registry.allEvents()) {
    if (event.to_status !== "fingerprinted") {
      continue;
    }
    const canonicalLocator = stringOrNull(event.detail.canonical_locator);
    const rawSha256 = stringOrNull(event.detail.raw_sha256);
    if (!canonicalLocator || !rawSha256) {
      continue;
    }
    const key = `${canonicalLocator}\u0000${rawSha256}`;
    const bucket = sourceVersionIdsByFingerprint.get(key) ?? new Set<string>();
    bucket.add(event.source_version_id);
    sourceVersionIdsByFingerprint.set(key, bucket);
  }

  let duplicateRows = 0;
  for (const bucket of sourceVersionIdsByFingerprint.values()) {
    if (bucket.size > 1) {
      duplicateRows += bucket.size - 1;
    }
  }
  return duplicateRows;
}

/**
 * For every exact- and near-duplicate pair seeded into the corpus, checks
 * whether calling `analyzeDuplicates` against one finalized member
 * (excluding its own fingerprint from the "known" set) actually surfaces
 * the other member as a candidate of the expected kind (`already-ingested`
 * for exact pairs, `possible-duplicate` for near pairs). Reports recall as
 * `observed / expected` for each gate, matching the brief's 100%-exact /
 * >=95%-near thresholds.
 *
 * Every seeded pair counts toward `expected`, including one whose member(s)
 * were never finalized (for example left mid-flight by an interrupted,
 * non-resumed soak run) -- such a pair can never possibly be recalled and
 * must count as an outright miss, not be silently excluded from the
 * denominator, which would otherwise artificially inflate the reported
 * recall ratio. A gate with zero seeded pairs (`expected === 0`) measured
 * nothing at all and must never be reported as a (vacuous) pass.
 */
function computeDuplicateGates(
  corpus: SoakCorpus,
  processedFingerprints: readonly ProcessedFingerprint[],
  maxSimHashDistance: number,
): { exactDuplicateGate: SoakDuplicateGate; nearDuplicateGate: SoakDuplicateGate } {
  const byCanonicalLocator = new Map<string, ProcessedFingerprint>();
  for (const entry of processedFingerprints) {
    byCanonicalLocator.set(entry.fingerprint.canonicalLocator, entry);
  }

  const pairMembers = new Map<string, SoakCorpusFile[]>();
  for (const file of corpus.files) {
    if (file.pairKey === null) {
      continue;
    }
    const members = pairMembers.get(file.pairKey) ?? [];
    members.push(file);
    pairMembers.set(file.pairKey, members);
  }

  let exactExpected = 0;
  let exactObserved = 0;
  let nearExpected = 0;
  let nearObserved = 0;

  for (const [pairKey, members] of pairMembers) {
    if (members.length !== 2) {
      continue;
    }
    const isExact = pairKey.startsWith("exact-");
    const fileA = members[0]!;
    const fileB = members[1]!;

    // The pair was genuinely seeded regardless of whether either member
    // ever got finalized -- it always counts toward the denominator.
    if (isExact) {
      exactExpected += 1;
    } else {
      nearExpected += 1;
    }

    const entryA = byCanonicalLocator.get(fileA.path);
    const entryB = byCanonicalLocator.get(fileB.path);
    if (!entryA || !entryB) {
      // A member that was never finalized can never be recalled -- an
      // outright miss, not an exclusion from `expected`.
      continue;
    }

    const known = processedFingerprints
      .filter((entry) => entry.sourceVersionId !== entryA.sourceVersionId)
      .map((entry) => entry.fingerprint);
    const candidates = analyzeDuplicates(entryA.fingerprint, known, maxSimHashDistance);
    const expectedKind = isExact ? "already-ingested" : "possible-duplicate";
    const found = candidates.some(
      (candidate) => candidate.sourceId === entryB.fingerprint.sourceId && candidate.kind === expectedKind,
    );

    if (found) {
      if (isExact) {
        exactObserved += 1;
      } else {
        nearObserved += 1;
      }
    }
  }

  // A zero-denominator gate measured nothing at all: report 0% recall and
  // never let it pass, rather than the previous vacuous 100%/pass.
  const exactRecall = exactExpected === 0 ? 0 : exactObserved / exactExpected;
  const nearRecall = nearExpected === 0 ? 0 : nearObserved / nearExpected;

  return {
    exactDuplicateGate: {
      expected: exactExpected,
      observed: exactObserved,
      recallRatio: exactRecall,
      passed: exactExpected > 0 && exactRecall >= 1,
    },
    nearDuplicateGate: {
      expected: nearExpected,
      observed: nearObserved,
      recallRatio: nearRecall,
      passed: nearExpected > 0 && nearRecall >= 0.95,
    },
  };
}
