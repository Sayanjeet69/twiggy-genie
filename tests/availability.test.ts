import { describe, expect, it } from "vitest";
import { catalogue } from "../backend/catalogue/service.js";
import { restaurantQuery, searchQuery } from "../backend/catalogue/query.js";
import type { Preferences } from "../backend/commerce/input.js";
import { quote, type Line } from "../backend/commerce/rules.js";
import type { Venue } from "../backend/catalogue/data.js";

const noon = new Date("2026-12-23T13:00:00+05:30");
const night = new Date("2026-12-23T23:30:00+05:30");
const dish = {
  name: "Dosa",
  veg_type: "veg" as const,
  spice_level: 2,
  jain_friendly: true,
  allergens: [],
  prep_minutes: 10,
};
const venue = (id: string, is_open: boolean, open_hours: string): Venue => ({
  id: "R00" + id,
  name: "Venue " + id,
  city: "Bengaluru",
  cuisine: "South Indian",
  rating: 4,
  price_band: 2,
  is_open,
  open_hours,
  lat: 12.97,
  lng: 77.59,
  dishes: [
    {
      ...dish,
      id: "D000" + id,
      restaurant_id: "R00" + id,
      price: 100,
      rating: 4,
    },
  ],
});
const rows = [
  venue("1", true, "10:00-23:00"),
  venue("2", true, "18:00-02:00"),
  venue("3", false, "00:00-23:59"),
];
const at = (now: Date) =>
  catalogue(
    async () => rows,
    () => now,
  );
const profile: Preferences = {
  diet: "veg",
  exclusions: [],
  city: "Bengaluru",
  lat: null,
  lng: null,
  budget: null,
};
const line: Line = {
  ...dish,
  dishId: "D0001",
  quantity: 1,
  unitPrice: 100,
  restaurantId: "R001",
  restaurantName: "Venue 1",
  city: "Bengaluru",
  lat: 12.97,
  lng: 77.59,
  is_open: true,
  open_hours: "10:00-23:00",
};
describe("is_open decides ordering and open_hours informs", () => {
  it("lists and recommends venues outside their listed hours", async () => {
    const list = await at(noon).list(
      restaurantQuery.parse({ available: "true" }),
    );
    expect(list.items).toMatchObject([
      { id: "R001", available: true, availability: "open" },
      {
        id: "R002",
        available: true,
        availability: "outside_hours",
        open_hours: "18:00-02:00",
      },
    ]);
    const found = (await at(noon).dishes(searchQuery.parse({})))!.items;
    expect(found.map((d) => d.id)).toEqual(["D0001", "D0002"]);
    expect(found[0].explanation.join()).not.toMatch(/hours/);
    expect(found[1].explanation).toContain(
      "Outside listed hours (18:00-02:00 IST)",
    );
  });
  it("puts venues inside their listed hours first at any time", async () => {
    const found = (await at(night).dishes(searchQuery.parse({})))!.items;
    expect(found.map((d) => d.id)).toEqual(["D0002", "D0001"]);
  });
  it("never recommends or quotes a closed venue, even inside its hours", async () => {
    for (const now of [noon, night]) {
      const found = (await at(now).dishes(searchQuery.parse({})))!.items;
      expect(found.map((d) => d.id)).not.toContain("D0003");
      expect(() =>
        quote([{ ...line, is_open: false }], profile, now, 15, null),
      ).toThrow(/unavailable/);
    }
  });
  it("quotes outside listed hours with a warning only then", () => {
    expect(quote([line], profile, noon, 15, null).warnings.join()).not.toMatch(
      /hours/,
    );
    const late = quote([line], profile, night, 15, null);
    expect(late.warnings.join()).toMatch(
      /outside its listed hours.*10:00-23:00/,
    );
    expect(late.extraRequired).toBe(false);
  });
});
