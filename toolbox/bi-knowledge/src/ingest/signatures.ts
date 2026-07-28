import { open } from "node:fs/promises";

/**
 * MIME types this ingestion boundary will accept. Anything else is rejected
 * before any downstream processing occurs.
 */
export type SupportedMimeType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "text/csv"
  | "text/html"
  | "text/plain"
  | "text/markdown"
  | "image/png"
  | "image/jpeg";

const EXTENSION_MIME: Readonly<Record<string, SupportedMimeType>> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".html": "text/html",
  ".htm": "text/html",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/** Number of bytes read from the start of a file to determine its signature. */
const SIGNATURE_PREFIX_BYTES = 4096;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PDF_SIGNATURE = Buffer.from("%PDF-", "ascii");
/** Compound File Binary signature used by legacy/encrypted Office documents. */
const CFB_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

interface ExecutableSignature {
  readonly label: string;
  readonly bytes: Buffer;
  readonly offset?: number;
}

const EXECUTABLE_SIGNATURES: readonly ExecutableSignature[] = [
  { label: "Windows PE/DOS", bytes: Buffer.from([0x4d, 0x5a]) },
  { label: "ELF", bytes: Buffer.from([0x7f, 0x45, 0x4c, 0x46]) },
  { label: "Mach-O 32-bit", bytes: Buffer.from([0xfe, 0xed, 0xfa, 0xce]) },
  { label: "Mach-O 64-bit", bytes: Buffer.from([0xfe, 0xed, 0xfa, 0xcf]) },
  { label: "Mach-O 32-bit (reversed)", bytes: Buffer.from([0xce, 0xfa, 0xed, 0xfe]) },
  { label: "Mach-O 64-bit (reversed)", bytes: Buffer.from([0xcf, 0xfa, 0xed, 0xfe]) },
  { label: "Mach-O universal", bytes: Buffer.from([0xca, 0xfe, 0xba, 0xbe]) },
  { label: "shebang script", bytes: Buffer.from("#!", "ascii") },
];

function startsWith(buffer: Buffer, signature: Buffer, offset = 0): boolean {
  if (buffer.length < offset + signature.length) {
    return false;
  }
  return buffer.subarray(offset, offset + signature.length).equals(signature);
}

function detectExecutableSignature(prefix: Buffer): string | null {
  for (const signature of EXECUTABLE_SIGNATURES) {
    if (startsWith(prefix, signature.bytes, signature.offset ?? 0)) {
      return signature.label;
    }
  }
  return null;
}

/**
 * Validates that a byte prefix decodes as well-formed UTF-8 text with no NUL
 * bytes. The prefix may end mid-codepoint (it is a bounded read, not the full
 * file), so decoding uses streaming mode to tolerate a truncated trailing
 * sequence while still rejecting genuinely invalid bytes.
 */
function isValidUtf8TextPrefix(prefix: Buffer): boolean {
  if (prefix.includes(0x00)) {
    return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(prefix, { stream: true });
    return true;
  } catch {
    return false;
  }
}

const HTML_MARKER_PATTERN = /<!doctype html|<html[\s>]/i;

function looksLikeHtml(prefix: Buffer): boolean {
  if (!isValidUtf8TextPrefix(prefix)) {
    return false;
  }
  const text = prefix.toString("utf8");
  return HTML_MARKER_PATTERN.test(text);
}

async function readSignaturePrefix(filePath: string): Promise<Buffer> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(SIGNATURE_PREFIX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Verifies that a staged file's byte signature matches the MIME type implied
 * by its (already-approved) extension. Throws with a descriptive message on
 * any mismatch, unsupported extension, executable signature, or encrypted
 * container so callers can fail closed.
 */
export async function verifySupportedSignature(
  filePath: string,
  extension: string,
): Promise<SupportedMimeType> {
  const normalizedExtension = extension.toLowerCase();
  const expectedMimeType = EXTENSION_MIME[normalizedExtension];
  if (!expectedMimeType) {
    throw new Error(`Unsupported source extension: ${extension}`);
  }

  const prefix = await readSignaturePrefix(filePath);

  const executableLabel = detectExecutableSignature(prefix);
  if (executableLabel) {
    throw new Error(
      `Refusing to stage a file with an executable (${executableLabel}) signature disguised as ${extension}`,
    );
  }

  switch (expectedMimeType) {
    case "application/pdf":
      if (!startsWith(prefix, PDF_SIGNATURE)) {
        throw new Error(`File does not match the PDF signature expected for extension ${extension}`);
      }
      return expectedMimeType;
    case "image/png":
      if (!startsWith(prefix, PNG_SIGNATURE)) {
        throw new Error(`File does not match the PNG signature expected for extension ${extension}`);
      }
      return expectedMimeType;
    case "image/jpeg":
      if (!startsWith(prefix, JPEG_SIGNATURE)) {
        throw new Error(`File does not match the JPEG signature expected for extension ${extension}`);
      }
      return expectedMimeType;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      if (startsWith(prefix, CFB_SIGNATURE)) {
        throw new Error(
          `File appears to be an encrypted or legacy compound-binary Office document, which is not supported for extension ${extension}`,
        );
      }
      if (!startsWith(prefix, ZIP_SIGNATURE)) {
        throw new Error(`File does not match the ZIP/OOXML signature expected for extension ${extension}`);
      }
      return expectedMimeType;
    case "text/html":
      if (!looksLikeHtml(prefix)) {
        throw new Error(`File does not contain recognizable HTML markup expected for extension ${extension}`);
      }
      return expectedMimeType;
    case "text/csv":
    case "text/plain":
    case "text/markdown":
      if (!isValidUtf8TextPrefix(prefix)) {
        throw new Error(`File is not valid UTF-8 text as expected for extension ${extension}`);
      }
      return expectedMimeType;
    default: {
      const exhaustiveCheck: never = expectedMimeType;
      throw new Error(`Unhandled MIME type: ${String(exhaustiveCheck)}`);
    }
  }
}
