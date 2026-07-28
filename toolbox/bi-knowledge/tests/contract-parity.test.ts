import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml } from "yaml";

import { publicToolNames } from "../src/mcp.js";

test("MCP handlers match the declared six-tool contract", async () => {
  const contractPath = path.resolve(import.meta.dir, "../config/tool-contract.yaml");
  const contract = parseYaml(await readFile(contractPath, "utf8")) as {
    tools?: Array<{ name?: unknown }>;
  };
  const declared = (contract.tools ?? []).map((tool) => tool.name).sort();
  const registered = [...publicToolNames].sort();

  expect(declared).toEqual(registered);
  expect(registered).not.toContain("resolve_domain");
  expect(registered).toHaveLength(6);
});
