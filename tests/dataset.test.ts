import { it, expect } from "vitest";
import { csv, readDataset, validate } from "../scripts/dataset.js";
it("normalizes CSV types without altering quoted text", () => {
  expect(csv('name,is_open,lat,allergens\n"a,b",False,12.50,soy;egg')).toEqual([
    { name: "a,b", is_open: false, lat: 12.5, allergens: ["soy", "egg"] },
  ]);
});
it("checks the original pairs by ID and reports anomalies", () => {
  const data = readDataset();
  data.dishCsv.reverse();
  const report = validate(data);
  expect(report).toMatchObject({
    restaurants: 120,
    dishes: 3000,
    intents: 40,
    errors: [],
  });
  expect(report.warnings.join(" ")).toContain("430 dishes");
});
it("reports duplicates, broken links, invalid types, missing rows and mismatches", () => {
  const data = readDataset();
  data.restaurants[0] = data.restaurants[1];
  data.intents.pop();
  Object.assign(data.dishes[1] as object, { veg_type: "unknown", price: "20" });
  Object.assign(data.dishCsv[2] as object, { price: 999 });
  const errors = validate(data).errors.join(" ");
  for (const message of [
    "duplicate",
    "unknown restaurant",
    "veg_type",
    "price",
    "expected 40",
    "CSV mismatch",
  ])
    expect(errors).toContain(message);
});
