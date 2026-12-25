import { describe, expect, it } from "vitest";
import { catalogue } from "../backend/catalogue/service.js";
import { centres, searchQuery } from "../backend/catalogue/query.js";
import { distanceKm } from "../backend/catalogue/delivery.js";
import { prefs, type Preferences } from "../backend/commerce/input.js";
import { quote, type Line } from "../backend/commerce/rules.js";
import { mergeSearch } from "../backend/mcp/policy.js";
import { refine } from "../backend/genie/policy.js";
import { parseCatalogue, readSource } from "../scripts/catalogue.js";

const at = new Date("2026-12-23T13:00:00+05:30");
const source = parseCatalogue(readSource());
const service = catalogue(
  async ({ city, id }) =>
    source.restaurants
      .filter((r) => (!city || r.city === city) && (!id || r.id === id))
      .map((r) => ({
        ...r,
        dishes: source.dishes.filter((d) => d.restaurant_id === r.id),
      })),
  () => at,
);
const saved: Preferences = {
  diet: "veg",
  exclusions: ["peanut"],
  city: "Bengaluru",
  lat: null,
  lng: null,
  budget: null,
};
const line: Line = {
  dishId: "D0001",
  name: "Dosa",
  quantity: 1,
  unitPrice: 100,
  veg_type: "veg",
  spice_level: 4,
  jain_friendly: true,
  allergens: [],
  prep_minutes: 10,
  restaurantId: "R001",
  restaurantName: "Lotus",
  city: "Bengaluru",
  lat: 12.99,
  lng: 77.6,
  is_open: true,
  open_hours: "10:00-23:00",
};
const price = (p: Partial<Preferences>, maxEta: number | null = null) =>
  quote([line], { ...saved, ...p }, at, 15, maxEta);

describe("city-only delivery estimates", () => {
  it.each(Object.keys(centres) as (keyof typeof centres)[])(
    "estimates from the centre of %s and repeats exactly",
    async (city) => {
      const q = () => mergeSearch({ ...saved, city }, searchQuery.parse({}));
      const first = await service.dishes(q());
      expect(first!.items.length).toBeGreaterThan(0);
      for (const d of first!.items) {
        const r = source.restaurants.find((x) => x.id === d.restaurant.id)!;
        const km = distanceKm(centres[city][0], centres[city][1], r.lat, r.lng);
        expect(d.eta).toEqual({
          kind: "approximate",
          minutes: Math.ceil(km * 4) + d.prep_minutes,
          distanceKm: Number(km.toFixed(2)),
          travelMinutes: Math.ceil(km * 4),
        });
        expect(d.explanation.join()).toContain("from the centre of " + city);
      }
      expect(await service.dishes(q())).toEqual(first);
    },
  );
  it("answers the first sample intent for a profile without coordinates", async () => {
    const found = await service.dishes(
      mergeSearch(
        saved,
        searchQuery.parse({ minSpice: "4", maxTotal: "300", maxEta: "30" }),
      ),
    );
    expect(found!.total).toBeGreaterThan(0);
    for (const d of found!.items) {
      expect(d.eta.minutes).toBeLessThanOrEqual(30);
      expect(d.total).toBeLessThanOrEqual(300);
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
    }
    const plan = {
      action: "search_dishes" as const,
      dish: "",
      restaurant: "",
      cuisine: "",
    };
    const text = "something spicy under 300 that arrives in 30 minutes";
    expect(refine({}, text, plan, saved)).toMatchObject({
      problem: "",
      filters: { maxEta: 30, maxTotal: 300, minSpice: 4 },
    });
    // Without a city there is still nothing to estimate from.
    expect(refine({}, text, plan, { ...saved, city: null }).problem).toMatch(
      /Which city/,
    );
  });
  it("still enforces the limit and reports unknown without a city", async () => {
    const none = await service.dishes(
      mergeSearch(saved, searchQuery.parse({ maxEta: "1" })),
    );
    expect(none!.total).toBe(0);
    const anywhere = await service.dishes(searchQuery.parse({}));
    expect(anywhere!.items[0].eta).toMatchObject({
      kind: "unknown",
      minutes: null,
    });
    const limited = await service.dishes(searchQuery.parse({ maxEta: "60" }));
    expect(limited!.total).toBe(0);
    expect(limited!.message).toMatch(/city/);
  });
  it("prefers real coordinates", async () => {
    const [d] = (await service.dishes(
      mergeSearch({ ...saved, lat: 12.99, lng: 77.6 }, searchQuery.parse({})),
    ))!.items;
    expect(d.eta.kind).toBe("simulated");
    expect(d.explanation.join()).not.toMatch(/centre/);
  });
});
describe("checkout with only a city", () => {
  it("labels the estimate and never fabricates a location", () => {
    const q = price({});
    expect(q.eta).toMatchObject({ kind: "approximate" });
    expect(q.eta.minutes).toBeGreaterThan(10);
    expect(q.warnings.join()).toMatch(
      /assumes the centre of Bengaluru, not your address/,
    );
    expect(q.preferences).toMatchObject({ lat: null, lng: null });
    expect(JSON.stringify(q)).not.toContain(String(centres.Bengaluru[0]));
  });
  it("uses real coordinates when saved", () => {
    const q = price({ lat: 12.99, lng: 77.6 });
    expect(q.eta).toMatchObject({ kind: "simulated", minutes: 10 });
    expect(q.warnings.join()).not.toMatch(/centre/);
  });
  it("applies an ETA limit, and refuses one without a city", () => {
    expect(price({}, 60).maxEta).toBe(60);
    expect(() => price({}, 10)).toThrow(/exceeds the limit/);
    expect(price({ city: null }).eta.kind).toBe("unknown");
    expect(() => price({ city: null }, 60)).toThrow(/city/);
  });
  it("rejects unsupported and mismatched cities", () => {
    expect(prefs.safeParse({ ...saved, city: "Kolkata" }).success).toBe(false);
    expect(searchQuery.safeParse({ city: "Kolkata" }).success).toBe(false);
    expect(() => price({ city: "Mumbai" })).toThrow(/city differ/);
  });
});
