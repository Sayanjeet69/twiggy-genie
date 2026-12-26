import type { HTMLButtonElement } from "happy-dom";
import { expect, it, vi } from "vitest";
import { open } from "./browser.js";

it("stores only explicit theme choices and keeps the Genie draft intact", async () => {
  const ui = await open();
  const { document, window } = ui;
  const toggle = (next: string) =>
    document.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch to ' + next + ' theme"]',
    );
  expect(window.localStorage.length).toBe(0);
  await ui.type("Dosa in Bengaluru");
  toggle("dark")!.click();
  await ui.see(() => toggle("light"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(window.localStorage.getItem("twiggy-theme")).toBe("dark");
  expect(ui.box().value).toBe("Dosa in Bengaluru");
  toggle("light")!.click();
  await ui.see(() => toggle("dark"));
  expect(window.localStorage.getItem("twiggy-theme")).toBe("light");
  expect(ui.sent("chat")).toEqual([]);
});

it("can still change theme with storage blocked", async () => {
  const { document, window, see } = await open();
  const save = vi
    .spyOn(window.localStorage, "setItem")
    .mockImplementation(() => {
      throw new Error("Storage unavailable");
    });
  try {
    document.querySelector<HTMLButtonElement>(".theme-switch")!.click();
    await see(() => document.documentElement.dataset.theme === "dark");
    expect(save).toHaveBeenCalled();
  } finally {
    save.mockRestore();
  }
});
