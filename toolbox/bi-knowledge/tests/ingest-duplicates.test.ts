import { describe, expect, test } from "bun:test";

import { analyzeDuplicates, type DuplicateFingerprint } from "../src/ingest/duplicates.js";

describe("duplicate analysis", () => {
  test("distinguishes exact, revisions, formatting variants, and near matches", () => {
    const candidates = analyzeDuplicates(
      {
        sourceId: "source:new",
        canonicalLocator: "https://knowledge.example.com/policy",
        rawSha256: "a".repeat(64),
        normalizedTextSha256: "b".repeat(64),
        simHash: "simhash64:v1:0000000000000000",
      },
      [
        {
          sourceId: "source:exact",
          canonicalLocator: "https://other.example.com/copy",
          rawSha256: "a".repeat(64),
          normalizedTextSha256: "b".repeat(64),
          simHash: "simhash64:v1:0000000000000000",
        },
        {
          sourceId: "source:revision",
          canonicalLocator: "https://knowledge.example.com/policy",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "d".repeat(64),
          simHash: "simhash64:v1:000000000000000f",
        },
      ],
      8,
    );

    expect(candidates.find((item) => item.sourceId === "source:exact")?.kind).toBe(
      "already-ingested",
    );
    expect(candidates.find((item) => item.sourceId === "source:revision")?.kind).toBe(
      "new-version",
    );
  });

  test("flags a format-variant when only the normalized text hash matches", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "https://knowledge.example.com/policy",
      rawSha256: "a".repeat(64),
      normalizedTextSha256: "b".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          sourceId: "source:variant",
          canonicalLocator: "https://other.example.com/converted",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "b".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
      ],
      8,
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.kind).toBe("format-variant");
    expect(candidates[0]?.evidence.some((line) => line.includes("normalized_text_sha256"))).toBe(
      true,
    );
  });

  test("flags a possible-duplicate when only the SimHash distance is within threshold", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "https://knowledge.example.com/policy",
      rawSha256: "a".repeat(64),
      normalizedTextSha256: "b".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          sourceId: "source:near",
          canonicalLocator: "https://other.example.com/similar",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "d".repeat(64),
          simHash: "simhash64:v1:0000000000000007",
        },
      ],
      8,
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.kind).toBe("possible-duplicate");
    expect(candidates[0]?.simHashDistance).toBe(3);
    expect(candidates[0]?.evidence.some((line) => line.includes("simhash64"))).toBe(true);
  });

  test("omits known sources that share no evidence with the current source", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "https://knowledge.example.com/policy",
      rawSha256: "a".repeat(64),
      normalizedTextSha256: "b".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          sourceId: "source:unrelated",
          canonicalLocator: "https://other.example.com/unrelated",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "d".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
      ],
      8,
    );

    expect(candidates).toHaveLength(0);
  });

  test("includes a candidate exactly at the SimHash threshold and excludes one above it", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "https://knowledge.example.com/policy",
      rawSha256: "a".repeat(64),
      normalizedTextSha256: "b".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          // distance 3 (popcount of 0x7), at the threshold.
          sourceId: "source:at-threshold",
          canonicalLocator: "https://other.example.com/at-threshold",
          rawSha256: "c".repeat(64),
          normalizedTextSha256: "d".repeat(64),
          simHash: "simhash64:v1:0000000000000007",
        },
        {
          // distance 4 (popcount of 0xf), one above the threshold.
          sourceId: "source:above-threshold",
          canonicalLocator: "https://other.example.com/above-threshold",
          rawSha256: "e".repeat(64),
          normalizedTextSha256: "f".repeat(64),
          simHash: "simhash64:v1:000000000000000f",
        },
      ],
      3,
    );

    expect(candidates.find((item) => item.sourceId === "source:at-threshold")?.kind).toBe(
      "possible-duplicate",
    );
    expect(candidates.find((item) => item.sourceId === "source:above-threshold")).toBeUndefined();
  });

  test("sorts candidates by classification precedence, then distance, then source ID", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          sourceId: "source:b-possible",
          canonicalLocator: "loc:other-b",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "8".repeat(64),
          simHash: "simhash64:v1:0000000000000003",
        },
        {
          sourceId: "source:variant",
          canonicalLocator: "loc:other-variant",
          rawSha256: "7".repeat(64),
          normalizedTextSha256: "2".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
        {
          sourceId: "source:a-possible",
          canonicalLocator: "loc:other-a",
          rawSha256: "6".repeat(64),
          normalizedTextSha256: "5".repeat(64),
          simHash: "simhash64:v1:0000000000000003",
        },
        {
          sourceId: "source:version",
          canonicalLocator: "loc:new",
          rawSha256: "4".repeat(64),
          normalizedTextSha256: "3".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
        {
          sourceId: "source:sameByte",
          canonicalLocator: "loc:other-sameByte",
          rawSha256: "1".repeat(64),
          normalizedTextSha256: "3".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
      ],
      8,
    );

    expect(candidates.map((item) => item.sourceId)).toEqual([
      "source:sameByte",
      "source:version",
      "source:variant",
      "source:a-possible",
      "source:b-possible",
    ]);
  });

  test("never assigns a human classification; the field stays reserved and unset", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        { // already-ingested
          sourceId: "source:exact",
          canonicalLocator: "loc:other",
          rawSha256: "1".repeat(64),
          normalizedTextSha256: "9".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
        { // new-version
          sourceId: "source:revision",
          canonicalLocator: "loc:new",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "9".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
        { // format-variant
          sourceId: "source:variant",
          canonicalLocator: "loc:other-2",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "2".repeat(64),
          simHash: "simhash64:v1:ffffffffffffffff",
        },
        { // possible-duplicate
          sourceId: "source:near",
          canonicalLocator: "loc:other-3",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "9".repeat(64),
          simHash: "simhash64:v1:0000000000000003",
        },
      ],
      8,
    );

    expect(candidates).toHaveLength(4);
    for (const candidate of candidates) {
      expect(candidate.humanClassification).toBeNull();
    }
  });

  test("is deterministic for repeated calls with identical input", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };
    const known: DuplicateFingerprint[] = [
      {
        sourceId: "source:revision",
        canonicalLocator: "loc:new",
        rawSha256: "9".repeat(64),
        normalizedTextSha256: "9".repeat(64),
        simHash: "simhash64:v1:0000000000000003",
      },
    ];

    const first = analyzeDuplicates(current, known, 8);
    const second = analyzeDuplicates(current, known, 8);

    expect(second).toEqual(first);
  });

  test("breaks ties using runtime-stable code-unit ordering, not locale collation", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          // Same tier (possible-duplicate) and same distance as the other
          // entry below, so only the sourceId tie-break decides order.
          sourceId: "source:a-name",
          canonicalLocator: "loc:other-a",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "8".repeat(64),
          simHash: "simhash64:v1:0000000000000007",
        },
        {
          sourceId: "source:C-name",
          canonicalLocator: "loc:other-c",
          rawSha256: "7".repeat(64),
          normalizedTextSha256: "6".repeat(64),
          simHash: "simhash64:v1:0000000000000007",
        },
      ],
      8,
    );

    // en-US locale collation treats case as a secondary key, so
    // "source:a-name" sorts before "source:C-name" under `localeCompare`.
    expect("source:a-name".localeCompare("source:C-name")).toBeLessThan(0);
    // UTF-16 code-unit order disagrees: "C" (U+0043) precedes "a" (U+0061).
    // The tie-break must use this runtime-stable ordering, not locale collation.
    expect(candidates.map((item) => item.sourceId)).toEqual([
      "source:C-name",
      "source:a-name",
    ]);
  });

  test("still classifies tiers 1-3 when the matched SimHash is malformed or a future version", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const candidates = analyzeDuplicates(
      current,
      [
        {
          // Tier 1 (already-ingested) via raw_sha256, despite a malformed simhash.
          sourceId: "source:exact-malformed",
          canonicalLocator: "loc:other-exact",
          rawSha256: "1".repeat(64),
          normalizedTextSha256: "9".repeat(64),
          simHash: "not-a-simhash-at-all",
        },
        {
          // Tier 2 (new-version) via canonical_locator, despite a future-version simhash.
          sourceId: "source:revision-future",
          canonicalLocator: "loc:new",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "9".repeat(64),
          simHash: "simhash64:v2:0000000000000000",
        },
        {
          // Tier 3 (format-variant) via normalized_text_sha256, despite a malformed simhash.
          sourceId: "source:variant-malformed",
          canonicalLocator: "loc:other-variant",
          rawSha256: "9".repeat(64),
          normalizedTextSha256: "2".repeat(64),
          simHash: "simhash64:v1:zzzzzzzzzzzzzzzz",
        },
        {
          // No deterministic tier matches, and the only signal (simhash) is
          // malformed, so this candidate must be omitted -- not thrown.
          sourceId: "source:malformed-only",
          canonicalLocator: "loc:other-malformed-only",
          rawSha256: "8".repeat(64),
          normalizedTextSha256: "7".repeat(64),
          simHash: "simhash64:v1:not-hex-at-all!!",
        },
      ],
      8,
    );

    expect(candidates.find((item) => item.sourceId === "source:exact-malformed")?.kind).toBe(
      "already-ingested",
    );
    expect(candidates.find((item) => item.sourceId === "source:exact-malformed")?.simHashDistance).toBeNull();

    expect(candidates.find((item) => item.sourceId === "source:revision-future")?.kind).toBe(
      "new-version",
    );
    expect(candidates.find((item) => item.sourceId === "source:revision-future")?.simHashDistance).toBeNull();

    expect(candidates.find((item) => item.sourceId === "source:variant-malformed")?.kind).toBe(
      "format-variant",
    );
    expect(candidates.find((item) => item.sourceId === "source:variant-malformed")?.simHashDistance).toBeNull();

    expect(candidates.find((item) => item.sourceId === "source:malformed-only")).toBeUndefined();
    expect(candidates).toHaveLength(3);
  });

  test("accepts maxSimHashDistance at the valid 0 and 64 boundaries", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    expect(() => analyzeDuplicates(current, [], 0)).not.toThrow();
    expect(() => analyzeDuplicates(current, [], 64)).not.toThrow();
  });

  test.each([
    ["NaN", Number.NaN],
    ["positive infinity", Number.POSITIVE_INFINITY],
    ["negative infinity", Number.NEGATIVE_INFINITY],
    ["negative", -1],
    ["fractional", 3.5],
    ["above the 64-bit Hamming maximum", 65],
  ])("rejects a maxSimHashDistance that is %s", (_label, value) => {
    const current: DuplicateFingerprint = {
      sourceId: "source:new",
      canonicalLocator: "loc:new",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    expect(() => analyzeDuplicates(current, [], value)).toThrow(RangeError);
  });

  test("stays fast against a large known set instead of degrading quadratically", () => {
    const current: DuplicateFingerprint = {
      sourceId: "source:scale-current",
      canonicalLocator: "https://knowledge.example.com/scale",
      rawSha256: "1".repeat(64),
      normalizedTextSha256: "2".repeat(64),
      simHash: "simhash64:v1:0000000000000000",
    };

    const known: DuplicateFingerprint[] = Array.from({ length: 20_000 }, (_, index) => ({
      sourceId: `source:scale-${index}`,
      canonicalLocator: `https://other.example.com/doc-${index}`,
      rawSha256: index.toString(16).padStart(64, "0"),
      normalizedTextSha256: (index + 1).toString(16).padStart(64, "0"),
      simHash: "simhash64:v1:ffffffffffffffff",
    }));
    known.push({
      sourceId: "source:scale-needle",
      canonicalLocator: "https://other.example.com/needle",
      rawSha256: "9".repeat(64),
      normalizedTextSha256: "8".repeat(64),
      simHash: "simhash64:v1:0000000000000003",
    });

    const start = Date.now();
    const candidates = analyzeDuplicates(current, known, 8);
    const elapsedMs = Date.now() - start;

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.sourceId).toBe("source:scale-needle");
    expect(elapsedMs).toBeLessThan(2000);
  });
});
