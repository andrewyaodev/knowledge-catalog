import { parse as parseYaml } from "yaml";

export interface ParsedMarkdown {
  frontmatter: unknown;
  body: string;
}

export function parseFrontmatter(content: string, sourcePath = "markdown"): ParsedMarkdown {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    throw new Error(`${sourcePath}: YAML frontmatter must start on the first line`);
  }

  const closing = normalized.indexOf("\n---\n", 4);
  if (closing < 0) {
    throw new Error(`${sourcePath}: YAML frontmatter is missing a closing delimiter`);
  }

  const yamlText = normalized.slice(4, closing);
  let frontmatter: unknown;
  try {
    frontmatter = parseYaml(yamlText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${sourcePath}: invalid YAML frontmatter: ${message}`);
  }
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    throw new Error(`${sourcePath}: YAML frontmatter must be a mapping`);
  }

  return {
    frontmatter,
    body: normalized.slice(closing + 5).trim(),
  };
}
