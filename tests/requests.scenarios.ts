import type { Preferences } from "../backend/commerce/input.js";
import type { Fit, Step } from "./ordering.scenarios.js";

// Mission 11B final. Written and frozen before the code that they test. The runner
// in ordering.test.ts checks every dish against the original data files. After the
// first run only some cities changed, because Mumbai has no dessert or North Indian
// kitchens. No expectation was changed.

export type Case = {
  group:
    | "direct request"
    | "just talking"
    | "hinglish talk"
    | "after a question"
    | "with a full cart"
    | "missing or unsafe"
    | "latest spice"
    | "nothing better"
    | "several dishes";
  name: string;
  saved?: Partial<Preferences>;
  steps: Step[];
};
const order = (say: string, name: RegExp, quantity = 1): Step => ({
  say,
  then: "preview",
  quantity,
  cart: { name },
});
const dosa = order("Order me a masala dosa", /masala dosa/i);
const untouched = (say: string, more: Partial<Step> = {}): Step => ({
  say,
  then: "tell",
  lines: 0,
  ...more,
});
const talk = (group: Case["group"], lines: string[]): Case[] =>
  lines.map((say) => ({ group, name: say, steps: [untouched(say)] }));
const notRice: Fit = { name: /^(?!.*(?:jeera|lemon) rice)/i };

export const cases: Case[] = [
  // Naming the food is enough when the cart is empty.
  ...(
    [
      [order("chicken biryani for two", /chicken biryani/i, 2)],
      [
        {
          say: "a dessert under 150",
          then: "preview",
          quantity: 1,
          maxTotal: 150,
          cart: { cuisine: "Desserts" },
        },
        { city: "Pune" },
      ],
      [order("I want prawn curry", /prawn curry/i)],
      [
        {
          say: "jain food, gluten free",
          then: "preview",
          quantity: 1,
          cart: { diet: "jain", without: ["gluten"] },
        },
        { city: "Delhi" },
      ],
      [order("two masala dosas please", /masala dosa/i, 2)],
      [
        order("paneer butter masala", /paneer butter masala/i),
        { city: "Pune" },
      ],
      [order("I need a veg thali for lunch", /veg thali/i)],
      [order("We'll have three mutton biryanis", /mutton biryani/i, 3)],
      [
        {
          say: "Something spicy and vegetarian under ₹300, no peanuts",
          then: "preview",
          quantity: 1,
          maxTotal: 300,
          cart: { diet: "veg", minSpice: 4, without: ["peanut"] },
        },
      ],
      [
        {
          say: "a south indian breakfast under 250",
          then: "preview",
          quantity: 1,
          maxTotal: 250,
          cart: { cuisine: "South Indian" },
        },
      ],
      [
        {
          say: "hakka noodles, no egg",
          then: "preview",
          quantity: 1,
          cart: { name: /hakka noodles/i, without: ["egg"] },
        },
      ],
      [
        {
          ...order("rava upma from Dosa Express 2", /rava upma/i),
          says: /Dosa Express 2/,
        },
      ],
      [
        order("hi, gulab jamun for four please", /gulab jamun/i, 4),
        { city: "Pune" },
      ],
      [
        {
          say: "a vegetarian dinner within 40 minutes",
          then: "preview",
          quantity: 1,
          cart: { diet: "veg", maxEta: 40, notCuisine: "Desserts" },
        },
      ],
      [
        order(
          "okay so uh I skipped lunch and I'm starving so um I want a paneer biryani please",
          /paneer biryani/i,
        ),
      ],
      [order("mujhe ek paneer biryani chahiye", /paneer biryani/i)],
      [order("do masala dosa chahiye", /masala dosa/i, 2)],
    ] satisfies [Step, Partial<Preferences>?][]
  ).map(([step, saved]): Case => ({
    group: "direct request",
    name: step.say,
    saved,
    steps: [step],
  })),
  {
    group: "direct request",
    name: "after looking around first",
    steps: [
      { say: "show me dosas", then: "browse", cards: { name: /dosa/i } },
      order("chicken biryani for two", /chicken biryani/i, 2),
    ],
  },
  {
    group: "direct request",
    name: "and a quantity that changes twice",
    steps: [
      order("chicken biryani for two", /chicken biryani/i, 2),
      order("Yes, but make it three", /chicken biryani/i, 3),
      order("Remove one", /chicken biryani/i, 2),
    ],
  },

  // Talking about food is not asking for it.
  ...talk("just talking", [
    "I had chicken biryani yesterday.",
    "My friend likes masala dosa.",
    "Is paneer vegetarian?",
    "I don't feel like having pizza.",
    "I usually eat dosa for breakfast.",
    "What if I ordered two burgers?",
    "I love butter chicken",
    "maybe a masala dosa",
    "my kids want gulab jamun sometimes",
    "masala dosa was my favourite as a child",
    "chicken biryani or mutton biryani, which is better?",
    "paneer tikka sounds nice but not today",
    "I'll have to think about the biryani",
    "if I wanted a biryani for ten, what would it cost?",
    "the last time I wanted prawn curry it was closed",
    "she said she'll have a masala dosa",
    "I don't want biryani",
    "I want my money back",
    "dosa?",
    "so um my sister had the prawn curry last week and she would not stop talking about it",
    "I want a masala dosa, actually no wait, never mind",
    "hook me up with some grub",
  ]),
  ...(
    [
      ["I feel like having something sweet", {}],
      ["Sort me out with dinner", {}],
      ["I'm craving gulab jamun", { name: /gulab jamun/i }],
    ] satisfies [string, Fit][]
  ).map(([say, cards]): Case => ({
    group: "just talking",
    name: say,
    saved: { city: "Pune" },
    steps: [{ say, then: "browse", cards, lines: 0 }],
  })),
  {
    group: "just talking",
    name: "I want to see the biryani options",
    steps: [
      {
        say: "I want to see the biryani options",
        then: "browse",
        cards: { name: /biryani/i },
        lines: 0,
      },
    ],
  },
  ...talk("hinglish talk", [
    "Mujhe bas menu dekhna hai.",
    "mujhe dosa pasand hai",
    "kal maine biryani khayi thi",
    "mera bhai roz dosa khata hai",
    "shayad baad mein dosa mangwaunga",
    "kal biryani order kar di thi",
    "mujhe biryani nahi chahiye",
  ]),

  // An open question does not turn small talk into an answer.
  ...["I usually eat dosa", "My friend likes masala dosa"].map((say): Case => ({
    group: "after a question",
    name: say,
    steps: [{ say: "I want to order food", then: "ask" }, untouched(say)],
  })),
  {
    group: "after a question",
    name: "a real answer still counts",
    steps: [
      { say: "I want to order food", then: "ask" },
      order("paneer biryani, not too expensive", /paneer biryani/i),
    ],
  },

  // A cart that holds something is never changed without asking.
  ...[
    "I want a chicken biryani",
    "chicken biryani for two",
    "a dessert under 150",
    "something nice",
  ].map((say): Case => ({
    group: "with a full cart",
    name: say,
    saved: { city: say.includes("dessert") ? "Pune" : "Mumbai" },
    steps: [dosa, { say, then: "ask", quantity: 1 }],
  })),
  {
    group: "with a full cart",
    name: "I love biryani",
    steps: [dosa, { say: "I love biryani", then: "tell", quantity: 1 }],
  },

  // Nothing is added in place of a dish that is missing or unsafe.
  {
    group: "missing or unsafe",
    name: "a vegetarian who asks for chicken biryani",
    saved: { diet: "veg" },
    steps: [
      untouched("chicken biryani for two", {
        cards: { name: /biryani/i, diet: "veg" },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "a biryani that nobody sells",
    steps: [
      untouched("I want a mushroom biryani", {
        says: /mushroom biryani/i,
        cards: { name: /biryani/i },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "egg fried rice with an egg allergy",
    saved: { city: "Chennai", exclusions: ["egg"] },
    steps: [
      untouched("egg fried rice please", {
        cards: { name: /fried rice/i, without: ["egg"] },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "prawn curry with a shellfish allergy",
    saved: { city: "Chennai", exclusions: ["shellfish"] },
    steps: [
      untouched("I want prawn curry", {
        cards: { cuisine: "Seafood", without: ["shellfish"] },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "butter chicken for a vegetarian",
    saved: { city: "Pune", diet: "veg" },
    steps: [
      untouched("I want butter chicken", {
        cards: { ...notRice, cuisine: "North Indian", diet: "veg" },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "nothing related, then a wider search",
    steps: [
      untouched("order me some sushi", { says: /sushi.*widen/i }),
      { say: "Yes, widen the search", then: "browse", lines: 0 },
    ],
  },
  {
    group: "missing or unsafe",
    name: "a restaurant that does not exist",
    steps: [
      untouched("I want a masala dosa from Taj Palace", {
        says: /restaurant/i,
        cards: { name: /dosa/i },
      }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "a dessert that is the allergen",
    saved: { city: "Pune", exclusions: ["peanut"] },
    steps: [
      untouched("I want a peanut chikki", { cards: { without: ["peanut"] } }),
    ],
  },
  {
    group: "missing or unsafe",
    name: "an allergy that the catalogue cannot check",
    steps: [
      {
        say: "chicken biryani for two, I'm allergic to sesame",
        then: "ask",
        lines: 0,
        says: /sesame/,
      },
    ],
  },

  // The latest clear spice request wins, and nothing else loosens with it.
  {
    group: "latest spice",
    name: "less spicy in the cart",
    saved: { city: "Pune" },
    steps: [
      {
        say: "Something spicy",
        then: "preview",
        quantity: 1,
        cart: { minSpice: 4 },
      },
      { say: "Make it less spicy", then: "tell", cart: { maxSpice: 4 } },
      {
        say: "less spicy than that",
        then: "tell",
        fresh: false,
        cart: { maxSpice: 4 },
      },
    ],
  },
  {
    group: "latest spice",
    name: "less spicy on screen keeps every other limit",
    steps: [
      {
        say: "Show me spicy veg dishes under ₹300, no peanuts",
        then: "browse",
        cards: { minSpice: 4, diet: "veg" },
      },
      {
        say: "something less spicy",
        then: "browse",
        cards: { maxSpice: 3, diet: "veg", without: ["peanut"], maxPrice: 300 },
        keeps: { diet: "veg", maxTotal: 300, excludeAllergens: ["peanut"] },
      },
    ],
  },
  {
    group: "latest spice",
    name: "spicy after mild",
    steps: [
      {
        say: "Show me mild veg dishes",
        then: "browse",
        cards: { maxSpice: 2 },
      },
      {
        say: "actually show me spicy ones",
        then: "browse",
        cards: { minSpice: 4, diet: "veg" },
      },
    ],
  },

  // No better choice: say so, keep the cart and show its review again.
  {
    group: "nothing better",
    name: "cheaper than the cheapest",
    steps: [
      order("Order the cheapest dosa", /dosa/i),
      {
        say: "Something cheaper",
        then: "tell",
        quantity: 1,
        fresh: true,
        says: /no .*cheaper/i,
        cart: { name: /dosa/i },
      },
    ],
  },
  {
    group: "nothing better",
    name: "a milder gulab jamun",
    saved: { city: "Pune" },
    steps: [
      order("I want a gulab jamun", /gulab jamun/i),
      {
        say: "Swap it for something less spicy",
        then: "tell",
        quantity: 1,
        fresh: true,
        says: /no .*(?:less spicy|milder)/i,
        cart: { name: /gulab jamun/i },
      },
    ],
  },
  {
    group: "nothing better",
    name: "sooner than the quickest",
    steps: [
      order("Order the fastest dosa", /dosa/i),
      {
        say: "Can it arrive sooner?",
        then: "tell",
        quantity: 1,
        fresh: true,
        says: /quickest/i,
      },
    ],
  },
  {
    group: "several dishes",
    name: "two dishes at once are one question",
    steps: [
      {
        say: "Two masala dosas and one medu vada",
        then: "ask",
        lines: 0,
        says: /masala dosa.*medu vada/i,
      },
    ],
  },
];
