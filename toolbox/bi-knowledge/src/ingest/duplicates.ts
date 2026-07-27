import { simHashDistance } from "./fingerprints.js";

/**
 * Pre-extracted evidence for one source, ready to compare against other
 * sources without re-reading raw bytes. Callers (registry lookups, source
 * envelopes, conversion output) are responsible for producing these from the
 * underlying artifacts; this module never reads files or hashes text itself.
 */
export interface DuplicateFingerprint {
  sourceId: string;
  canonicalLocator: string;
  rawSha256: string;
  normalizedTextSha256: string;
  simHash: string;
}

/**
 * The human (or Copilot-assisted) judgment call that a reviewer records after
 * reading a `DuplicateCandidate`'s evidence. `analyzeDuplicates` never sets
 * this itself -- it always leaves it `null` -- because near-duplicate and
 * revision evidence is advisory only and must never trigger an automatic
 * merge or promotion.
 */
export type HumanDuplicateClassification =
  | "duplicate"
  | "revision"
  | "complementary"
  | "unrelated";

export interface DuplicateCandidate {
  sourceId: string;
  kind: "already-ingested" | "new-version" | "format-variant" | "possible-duplicate";
  evidence: string[];
  simHashDistance: number | null;
  /**
   * Reserved slot for the conversion report to record a human/Copilot
   * classification once reviewed. Always `null` when produced by
   * {@link analyzeDuplicates}.
   */
  humanClassification: HumanDuplicateClassification | null;
}

const CLASSIFICATION_PRECEDENCE: Record<DuplicateCandidate["kind"], number> = {
  "already-ingested": 0,
  "new-version": 1,
  "format-variant": 2,
  "possible-duplicate": 3,
};

interface TieredMatch {
  kind: DuplicateCandidate["kind"];
  evidence: string[];
}

function classifyDeterministicTiers(
  current: DuplicateFingerprint,
  known: DuplicateFingerprint,
): TieredMatch | null {
  if (known.rawSha256 === current.rawSha256) {
    return {
      kind: "already-ingested",
      evidence: [`raw_sha256 ${known.rawSha256} is byte-identical to the current source`],
    };
  }

  if (known.canonicalLocator === current.canonicalLocator) {
    return {
      kind: "new-version",
      evidence: [
        `canonical_locator "${known.canonicalLocator}" matches the current source, ` +
          "but raw_sha256 differs, indicating a new revision of the same document",
      ],
    };
  }

  if (known.normalizedTextSha256 === current.normalizedTextSha256) {
    return {
      kind: "format-variant",
      evidence: [
        `normalized_text_sha256 ${known.normalizedTextSha256} matches after removing ` +
          "formatting-only or container differences",
      ],
    };
  }

  return null;
}

function computeSimHashDistance(
  current: DuplicateFingerprint,
  known: DuplicateFingerprint,
): number | null {
  try {
    return simHashDistance(current.simHash, known.simHash);
  } catch {
    // A malformed simhash string means we cannot measure near-duplicate
    // distance for this pair; the deterministic tiers above still apply.
    return null;
  }
}

function compareCandidates(a: DuplicateCandidate, b: DuplicateCandidate): number {
  const precedenceDiff = CLASSIFICATION_PRECEDENCE[a.kind] - CLASSIFICATION_PRECEDENCE[b.kind];
  if (precedenceDiff !== 0) {
    return precedenceDiff;
  }

  const aDistance = a.simHashDistance ?? Number.POSITIVE_INFINITY;
  const bDistance = b.simHashDistance ?? Number.POSITIVE_INFINITY;
  if (aDistance !== bDistance) {
    return aDistance - bDistance;
  }

  return a.sourceId.localeCompare(b.sourceId);
}

/**
 * Classifies each `known` fingerprint against `current` using a fixed,
 * deterministic precedence: byte-identical content, then same document
 * identity with changed content (a revision), then formatting-only
 * variants, then near-duplicate SimHash evidence. Sources with none of
 * these signals are omitted entirely.
 *
 * This is a single linear pass over `known` (no nested comparisons across
 * `known` itself), so cost scales with `known.length`, not its square.
 *
 * The result is advisory evidence only: it never merges, promotes, or
 * otherwise mutates anything, and `humanClassification` is always `null`.
 */
export function analyzeDuplicates(
  current: DuplicateFingerprint,
  known: readonly DuplicateFingerprint[],
  maxSimHashDistance: number,
): DuplicateCandidate[] {
  const candidates: DuplicateCandidate[] = [];

  for (const candidate of known) {
    const tiered = classifyDeterministicTiers(current, candidate);
    const distance = computeSimHashDistance(current, candidate);

    if (tiered) {
      candidates.push({
        sourceId: candidate.sourceId,
        kind: tiered.kind,
        evidence: tiered.evidence,
        simHashDistance: distance,
        humanClassification: null,
      });
      continue;
    }

    if (distance !== null && distance <= maxSimHashDistance) {
      candidates.push({
        sourceId: candidate.sourceId,
        kind: "possible-duplicate",
        evidence: [
          `simhash64 distance ${distance} is within the configured threshold of ${maxSimHashDistance}`,
        ],
        simHashDistance: distance,
        humanClassification: null,
      });
    }
  }

  return candidates.sort(compareCandidates);
}
