import { mkdir, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "bun:test";

import {
  hashFile,
  hashText,
  normalizeExtractedText,
  simHash64,
  simHashDistance,
} from "../src/ingest/fingerprints.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function makeScratchDir(prefix: string): Promise<string> {
  const dir = path.join(packageRoot, ".test-artifacts", `${prefix}-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

describe("ingest fingerprints", () => {
  test("normalizes harmless Markdown differences", () => {
    const left = "# Policy\n\nCases   close after resolution.";
    const right = "Policy\r\n\r\nCases close after resolution.";
    expect(normalizeExtractedText(left)).toBe(normalizeExtractedText(right));
    expect(hashText(normalizeExtractedText(left))).toBe(hashText(normalizeExtractedText(right)));
  });

  test("shortlists related text without claiming equality", () => {
    const left = simHash64("A case moves from intake to triage, handling, and resolution.");
    const right = simHash64("Support cases move from intake through triage and handling to resolution.");
    const unrelated = simHash64("Invoices are recognized at the end of each fiscal month.");
    expect(simHashDistance(left, right)).toBeLessThan(simHashDistance(left, unrelated));
    expect(left).toMatch(/^simhash64:v1:[a-f0-9]{16}$/);
  });

  test("hashes file bytes without normalizing content", async () => {
    const scratchDir = await makeScratchDir("ingest-fingerprints");
    const filePath = path.join(scratchDir, "raw.txt");
    const contents = "Line 1\r\nLine 2\n";
    try {
      await writeFile(filePath, contents);
      expect(await hashFile(filePath)).toBe(createHash("sha256").update(contents).digest("hex"));
    } finally {
      await rm(scratchDir, { recursive: true, force: true });
    }
  });

  test("rejects malformed simhash values", () => {
    const valid = simHash64("The same document appears twice.");
    expect(() => simHashDistance("simhash64:v1:too-short", valid)).toThrow();
    expect(() => simHashDistance(valid, "simhash64:v1:too-short")).toThrow();
  });

  test("keeps repeated tokens stable past the 16-bit range", () => {
    const single = simHash64("alpha");
    const repeated = simHash64(Array.from({ length: 32_768 }, () => "alpha").join(" "));
    expect(repeated).toBe(single);
  });
});
