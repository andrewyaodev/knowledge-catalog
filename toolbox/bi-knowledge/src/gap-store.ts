import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { GapSignal } from "./contracts.js";

export interface GapStore {
  append(signal: GapSignal): Promise<void>;
}

export class JsonlGapStore implements GapStore {
  public constructor(private readonly filePath: string) {}

  public async append(signal: GapSignal): Promise<void> {
    const resolved = path.resolve(this.filePath);
    await mkdir(path.dirname(resolved), { recursive: true });
    await appendFile(resolved, `${JSON.stringify(signal)}\n`, { encoding: "utf8", flag: "a" });
  }

  public async readAll(): Promise<GapSignal[]> {
    try {
      const content = await readFile(path.resolve(this.filePath), "utf8");
      return content
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as GapSignal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }
  }
}
