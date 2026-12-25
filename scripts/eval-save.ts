import { renameSync, writeFileSync } from "node:fs";

/** Replaces the file in one step, so a crash never leaves half of it behind. */
export function writeJson(file: string, value: unknown) {
  writeFileSync(file + ".tmp", JSON.stringify(value, null, 1) + "\n");
  // Windows refuses while a virus scanner or indexer has the file open.
  for (let tries = 1; ; tries++)
    try {
      return renameSync(file + ".tmp", file);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (tries === 50 || !["EPERM", "EACCES", "EBUSY"].includes(code ?? ""))
        throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
}
