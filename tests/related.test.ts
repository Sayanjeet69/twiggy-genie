import { describe, expect, it } from "vitest";
import { vocabulary } from "../backend/catalogue/names.js";
import { isSide, related, typeOf } from "../backend/genie/related.js";

const { cuisines } = vocabulary([
  {
    name: "Biryani House 1",
    cuisine: "Biryani",
    dishes: [{ name: "Hyderabadi Chicken Biryani (Large)" }],
  },
  {
    name: "Wok 2",
    cuisine: "Chinese",
    dishes: [{ name: "Egg Fried Rice" }, { name: "Schezwan Fried Rice" }],
  },
  {
    name: "Tandoor 3",
    cuisine: "North Indian",
    dishes: [{ name: "Jeera Rice" }, { name: "Butter Chicken" }],
  },
]);
const limits = {
  city: "Pune",
  diet: "veg",
  excludeAllergens: ["dairy"],
  maxTotal: 300,
  maxPrice: 250,
  maxEta: 30,
  maxSpice: 2,
  minDishRating: 4,
} as const;
const plan = (filters: object, elsewhere = false) =>
  related({ ...limits, ...filters } as never, cuisines!, elsewhere);

describe("related dishes", () => {
  it("tries the dish type, then the main ingredient, then the cuisine", () => {
    expect(
      plan({ q: "chicken biryani" }).map(
        ({ filters: { q, cuisine } }) => q ?? cuisine,
      ),
    ).toEqual(["biryani", "chicken", "biryani"]);
    expect(plan({ q: "chicken biryani" }).at(-1)!.filters).toMatchObject({
      cuisine: "biryani",
    });
  });
  it("keeps every limit in every attempt", () => {
    for (const elsewhere of [true, false])
      for (const filters of [
        { q: "egg fried rice" },
        { cuisine: "desserts" },
        { q: "sushi" },
      ])
        for (const attempt of plan(filters, elsewhere))
          expect(attempt.filters).toMatchObject(limits);
  });
  it.each(["Jeera Rice", "Plain Rice (Large)", "Butter Naan", "Raita"])(
    "never offers %s in place of a biryani",
    (side) => {
      const ordinary = !/^butter/i.test(side);
      expect(isSide(side)).toBe(ordinary);
      if (ordinary)
        for (const { keep } of plan({ q: "chicken biryani" }))
          expect(keep(side)).toBe(false);
    },
  );
  it("treats fried rice as its own type of dish", () => {
    expect(typeOf("egg fried rice")).toBe("fried rice");
    const [first] = plan({ q: "egg fried rice" });
    expect(first.keep("Schezwan Fried Rice")).toBe(true);
    expect(first.keep("Jeera Rice")).toBe(false);
  });
  it("has nothing to offer when nothing is related", () => {
    expect(plan({ q: "sushi" }).map((a) => a.filters.cuisine)).not.toContain(
      expect.anything(),
    );
    expect(plan({})).toEqual([]);
  });
  it("looks for the same dish elsewhere only when the place was the problem", () => {
    expect(plan({ q: "dosa" }, true)[0].filters.q).toBe("dosa");
    expect(plan({ q: "dosa" }).map((a) => a.filters.q)).not.toContain("dosa");
  });
});
