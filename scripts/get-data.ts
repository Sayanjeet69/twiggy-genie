import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

// The public address given in the India AI Open Round 2 brief.
const source =
  "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";
const limit = 5_000_000;
/** SHA-256 of each original file. */
export const files: Record<string, string> = {
  "README.md":
    "15ee2593a9cf02bf73914b46c2cd5a4428fb03dbbb85daa2b59443a3c3c320b2",
  "dishes.csv":
    "ed8fe10bc0f576be5444e81fe093d5c9e68ee53c09640669550bb54640b92f95",
  "dishes.json":
    "c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23",
  "intents.json":
    "9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc",
  "restaurants.csv":
    "49dd90a100c5cab710b88e5e828d7276fa050f7d9f3ebf842f0caca1d6814dd8",
  "restaurants.json":
    "4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08",
};
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");
/** Reads the named files. A path in the archive is dropped, so it cannot lead anywhere. */
export function unpack(zip: Buffer, names: string[]) {
  const found = new Map<string, Buffer>();
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > zip.length)
    throw Error("The download is not a zip file");
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const length = zip.readUInt16LE(at + 28);
    const name = zip
      .toString("utf8", at + 46, at + 46 + length)
      .replace(/^.*\//, "");
    if (names.includes(name)) {
      const head = zip.readUInt32LE(at + 42);
      const start =
        head + 30 + zip.readUInt16LE(head + 26) + zip.readUInt16LE(head + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      found.set(
        name,
        zip.readUInt16LE(at + 10) === 0
          ? data
          : inflateRawSync(data, { maxOutputLength: limit }),
      );
    }
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return found;
}
/** Checks every file before writing the first, and never replaces a different one. */
export function save(
  found: Map<string, Buffer>,
  folder: string,
  wanted = files,
) {
  for (const [name, hash] of Object.entries(wanted)) {
    const data = found.get(name);
    if (!data || digest(data) !== hash)
      throw Error(name + " is missing or is not the original file");
    const path = join(folder, name);
    if (existsSync(path) && digest(readFileSync(path)) !== hash)
      throw Error(path + " has other content. It was not changed");
  }
  mkdirSync(folder, { recursive: true });
  const written: string[] = [];
  for (const name of Object.keys(wanted)) {
    const path = join(folder, name);
    if (existsSync(path)) continue;
    writeFileSync(path, found.get(name)!);
    written.push(name);
  }
  return written;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error("The server answered " + response.status);
    const zip = Buffer.from(await response.arrayBuffer());
    if (zip.length > limit) throw Error("The download is too large");
    const written = save(unpack(zip, Object.keys(files)), "data");
    console.log(
      written.length
        ? "Saved and checked in data/: " + written.join(", ")
        : "data/ already has the original files",
    );
  } catch (error) {
    console.error("No files written. " + (error as Error).message);
    process.exitCode = 1;
  }
}
