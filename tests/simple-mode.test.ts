import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { Brain } from "../backend/genie/provider.js";
import { open, world } from "./browser.js";
import { openShop } from "./shop.js";

const note = "Simple mode: AI is busy. Search and safety checks still work.";
const brain = {
  plan: vi.fn<Brain["plan"]>(),
  respond: vi.fn<Brain["respond"]>(),
};
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  brain.respond.mockReset().mockImplementation(async function* () {});
});
const { guest, chat, close } = openShop(brain);
afterAll(close);
const fails = (cause: string) =>
  brain.plan.mockReset().mockImplementation(async () => {
    throw Error("Planning failed", { cause });
  });

it.each(["429", "daily_cap", "timeout", "500", "503", "unreachable"])(
  "says that the AI is busy after %s",
  async (cause) => {
    fails(cause);
    const r = await chat(guest({ city: "Mumbai" }).token, "show me dosa");
    expect(r.picks.length).toBeGreaterThan(0);
    expect(r.busy).toBe(true);
  },
);
it("does not say it for an answer that could not be read, or for rules", async () => {
  fails("invalid_or_failed");
  const { token } = guest({ city: "Mumbai" });
  const r = await chat(token, "show me dosa");
  expect(r.planner).toBe("fallback");
  expect(r.busy).toBeUndefined();
  expect((await chat(token, "view my cart")).busy).toBeUndefined();
});
it.each([true, undefined])("shows the note only then (%s)", async (busy) => {
  const w = world();
  w.on["POST chat"] = () =>
    new Response(
      [
        { type: "answer", text: "Here are 3 picks.", limits: {} },
        { type: "done", planner: "fallback", busy },
      ]
        .map((e) => JSON.stringify(e))
        .join("\n") + "\n",
    );
  const ui = await open(w);
  await ui.say("dosa");
  await ui.see(() => ui.text().includes("Here are 3 picks."));
  await ui.see(() => !ui.box().disabled);
  expect(ui.text().includes(note)).toBe(!!busy);
});
