import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";
import { files, save, unpack } from "../scripts/get-data.js";

/** A small zip file: local headers, the central directory and the end record. */
function zip(entries: Record<string, string>) {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(8, 10);
    row.writeUInt32LE(data.length, 20);
    row.writeUInt32LE(raw.length, 24);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(at, 42);
    local.push(head, Buffer.from(name), data);
    central.push(row, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, ...central, end]);
}
const sum = (text: string) => createHash("sha256").update(text).digest("hex");
let folder = "";
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), "twiggy-data-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("knows the checksum of every file the tests read", () => {
  expect(Object.keys(files).sort()).toEqual([
    "README.md",
    "dishes.csv",
    "dishes.json",
    "intents.json",
    "restaurants.csv",
    "restaurants.json",
  ]);
  for (const [name, hash] of Object.entries(files))
    expect(sum(readFileSync("data/" + name, "utf8")), name).toBe(hash);
});
it("unpacks only the expected files, by name and never by path", () => {
  const found = unpack(
    zip({ "v1/a.json": "one", "../../b.json": "two", "v1/other.exe": "x" }),
    ["a.json", "b.json"],
  );
  expect([...found.keys()]).toEqual(["a.json", "b.json"]);
  expect(String(found.get("a.json"))).toBe("one");
});
it("refuses something that is not a zip file", () => {
  expect(() => unpack(Buffer.from("<html>Not found</html>"), ["a"])).toThrow(
    "not a zip file",
  );
});
it("writes nothing when one file is missing or has other content", () => {
  const wanted = { "a.json": sum("one"), "b.json": sum("two") };
  for (const entries of [
    { "a.json": "one" },
    { "a.json": "one", "b.json": "changed" },
  ]) {
    const found = unpack(zip(entries as Record<string, string>), [
      ...Object.keys(wanted),
    ]);
    expect(() => save(found, folder, wanted)).toThrow("b.json");
    expect(() => readFileSync(join(folder, "a.json"))).toThrow();
  }
});
it("keeps a local file that is different and says so", () => {
  const wanted = { "a.json": sum("one"), "b.json": sum("two") };
  writeFileSync(join(folder, "a.json"), "my own notes");
  const found = unpack(zip({ "a.json": "one", "b.json": "two" }), [
    ...Object.keys(wanted),
  ]);
  expect(() => save(found, folder, wanted)).toThrow(/a\.json.*not changed/);
  expect(readFileSync(join(folder, "a.json"), "utf8")).toBe("my own notes");
  rmSync(join(folder, "a.json"));
  expect(save(found, folder, wanted)).toEqual(["a.json", "b.json"]);
  expect(save(found, folder, wanted)).toEqual([]);
});
