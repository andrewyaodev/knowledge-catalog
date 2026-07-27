import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

const SIMHASH_PREFIX = "simhash64:v1:";
const SIMHASH_RE = /^simhash64:v1:([a-f0-9]{16})$/;
const TOKEN_RE = /[\p{Letter}\p{Number}]+/gu;

export async function hashFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

export function hashText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function normalizeExtractedText(text: string): string {
  const normalized = text.normalize("NFKC").replace(/\r\n?/g, "\n");
  const strippedLines = normalized.split("\n").map((line) =>
    line
      .replace(/^\s{0,3}#{1,6}\s+/u, "")
      .replace(/^\s{0,3}(?:[-*+]|(?:\d+\.))\s+/u, "")
      .toLowerCase()
      .trim(),
  );
  return strippedLines.join(" ").replace(/\s+/g, " ").trim();
}

export function simHash64(text: string): string {
  const normalized = normalizeExtractedText(text);
  const tokens = normalized.match(TOKEN_RE) ?? [];
  const vector = Array<number>(64).fill(0);

  for (const token of tokens) {
    const tokenHash = tokenDigest(token);
    for (let bit = 0; bit < 64; bit++) {
      const mask = 1n << BigInt(bit);
      vector[bit] += (tokenHash & mask) === 0n ? -1 : 1;
    }
  }

  let fingerprint = 0n;
  for (let bit = 0; bit < 64; bit++) {
    if (vector[bit] > 0) {
      fingerprint |= 1n << BigInt(bit);
    }
  }

  return `${SIMHASH_PREFIX}${fingerprint.toString(16).padStart(16, "0")}`;
}

export function simHashDistance(left: string, right: string): number {
  const leftHash = parseSimHash(left);
  const rightHash = parseSimHash(right);
  let bits = leftHash ^ rightHash;
  let distance = 0;

  while (bits > 0n) {
    bits &= bits - 1n;
    distance++;
  }

  return distance;
}

function tokenDigest(token: string): bigint {
  const digest = createHash("sha256").update(token, "utf8").digest();
  return digest.readBigUInt64BE(0);
}

function parseSimHash(value: string): bigint {
  const match = SIMHASH_RE.exec(value);
  if (!match) {
    throw new Error("invalid simhash64 fingerprint");
  }

  return BigInt(`0x${match[1]}`);
}
