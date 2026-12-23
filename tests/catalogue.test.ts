import { expect, it, vi } from "vitest";
import {
  parseCatalogue,
  readSource,
  runCatalogue,
} from "../scripts/catalogue.js";
import type { PrismaClient } from "../database/generated/client.js";

function fixture() {
  function table() {
    const rows: unknown[] = [];
    return {
      rows,
      findMany: () => rows,
      createMany: vi.fn(({ data }: { data: unknown[] }) =>
        rows.push(...structuredClone(data)),
      ),
    };
  }
  const tx = { restaurant: table(), dish: table() };
  const transaction = vi.fn((fn: (client: typeof tx) => unknown) => fn(tx));
  return {
    tx,
    transaction,
    db: { $transaction: transaction } as unknown as PrismaClient,
  };
}
it("preserves source fields including zero spice, repeated names and untrusted text", () => {
  const raw = readSource();
  const source = parseCatalogue(raw);
  expect(source).toEqual(raw);
  expect(source.dishes.some((d) => d.spice_level === 0)).toBe(true);
});
it("imports parents first and skips every write on rerun and verification", async () => {
  const { tx, db } = fixture();
  const raw = readSource();
  expect(await runCatalogue(db, raw, "seed")).toMatchObject({
    insertedRestaurants: 120,
    insertedDishes: 3000,
  });
  expect(tx.restaurant.createMany).toHaveBeenCalledBefore(tx.dish.createMany);
  tx.dish.rows.reverse();
  for (const mode of ["seed", "verify"] as const)
    expect(await runCatalogue(db, raw, mode)).toMatchObject({
      insertedRestaurants: 0,
      insertedDishes: 0,
    });
  expect(tx.restaurant.createMany).toHaveBeenCalledTimes(1);
  expect(tx.dish.createMany).toHaveBeenCalledTimes(1);
});
it("rejects a late invalid dish before the transaction starts", async () => {
  const { transaction, db } = fixture();
  const source = parseCatalogue(readSource());
  source.dishes[2999].spice_level = 6;
  await expect(runCatalogue(db, source, "seed")).rejects.toThrow("dishes.2999");
  expect(transaction).not.toHaveBeenCalled();
});
it("rejects duplicate IDs, imbalanced menus and lossy precision", () => {
  const source = parseCatalogue(readSource());
  source.dishes[1].id = source.dishes[0].id;
  expect(() => parseCatalogue(source)).toThrow("Duplicate");
  const other = parseCatalogue(readSource());
  other.dishes[0].restaurant_id = "R120";
  expect(() => parseCatalogue(other)).toThrow("25 dishes");
  other.restaurants[0].lat = 12.123456;
  expect(() => parseCatalogue(other)).toThrow("precision");
});
it("refuses conflicts before filling gaps and never repairs in verify mode", async () => {
  const { tx, db } = fixture();
  const source = parseCatalogue(readSource());
  await expect(runCatalogue(db, source, "verify")).rejects.toThrow("Missing");
  tx.dish.rows.push({ ...source.dishes[0], price: 0 });
  await expect(runCatalogue(db, source, "seed")).rejects.toThrow("conflicting");
  expect(tx.restaurant.createMany).not.toHaveBeenCalled();
  expect(tx.dish.createMany).not.toHaveBeenCalled();
});
