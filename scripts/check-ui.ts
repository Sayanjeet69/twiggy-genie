import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { Window, type HTMLInputElement } from "happy-dom";

// Exercise React and HTTP with real commerce. The isolated safety suite supplies a stub planner.
import { randomBytes } from "node:crypto";
export async function verifyUI(origin: string, accounts = false) {
  const window = new Window({ url: origin });
  const document = window.document;
  document.body.innerHTML = '<div id="root"></div>';
  const original = globalThis.fetch;
  const visited: string[] = [];
  let cookie = "";
  Object.assign(globalThis, {
    window,
    FormData: window.FormData,
    document,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    Event: window.Event,
  });
  globalThis.fetch = async (input, init) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      visited.push(input);
      const res = await original(new URL(input, origin), {
        ...init,
        headers: {
          ...init?.headers,
          Origin: origin,
          ...(cookie && { Cookie: cookie }),
        },
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return res;
    }
    return original(input, init);
  };
  const content = () => document.body.textContent ?? "";
  async function until(test: () => boolean) {
    for (let i = 0; i < (accounts ? 60 : 600); i++) {
      if (document.querySelector('[role="alert"]')) throw Error("UI error");
      if (test()) return;
      await wait(100);
    }
    throw Error("UI timeout");
  }
  const button = (name: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => !b.disabled && b.textContent?.trim().startsWith(name),
    );
  async function click(name: string) {
    console.log("React step", name);
    await until(() => !!button(name));
    button(name)!.click();
    await wait(50);
  }
  try {
    await import("../frontend/main.js");
    if (accounts) {
      await click("Sign in / Profile");
      await until(() => !!button("Register this guest"));
      const email = document.querySelector<HTMLInputElement>(
        'input[name="email"]',
      )!;
      const password = document.querySelector<HTMLInputElement>(
        'input[name="password"]',
      )!;
      email.value = "browser@example.test";
      password.value = randomBytes(18).toString("hex");
      await click("Register this guest");
      await until(
        () =>
          content().includes("browser@example.test") && !!button("My account"),
      );
      assert(!window.localStorage.length && !window.sessionStorage.length);
      await click("My account");
      const field = (name: string) =>
        document.querySelector<HTMLInputElement>('input[name="' + name + '"]')!;
      field("displayName").value = "Demo";
      field("budget").value = "3000";
      await click("Save profile");
      await until(() => !!button("Demo"));
      field("label").value = "Home";
      field("line").value = "12 Example Road";
      const city = field("line").form!.querySelector("select")!;
      city.value = "Bengaluru";
      await click("Save address");
      await click("Select");
      await until(() => content().includes("Home (selected)"));
      field("q").value = "dosa";
      // Happy DOM uses floating-point remainder for step validation.
      field("minDishRating").value = "0.01";
      await click("Search dishes");
      await until(() => !!button("Add to cart"));
      await click("Close");
    }
    await click("Veg dosa in Bengaluru");
    await click("+ Add");
    await until(() => !!button("Review checkout"));
    if (accounts) {
      const before = document.querySelector("aside");
      const restored = Object.assign(new window.Event("pageshow"), {
        persisted: true,
      });
      window.dispatchEvent(restored);
      await until(
        () =>
          document.querySelector("aside") !== before &&
          !!button("Demo") &&
          !!button("Review checkout"),
      );
      assert(content().includes("Home (selected)"));
    }
    const bag = document.querySelector("aside")!;
    const dish = bag
      .querySelector(".line small")!
      .textContent!.match(/D\d{4}/)![0];
    const price = Number(
      bag.querySelector(".total")!.textContent!.split("₹")[1],
    );
    assert(price > 0);
    const quantity = Math.floor(2000 / price) + 1;
    const input = document.querySelector("input")!;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(input, "Set " + dish + " to " + quantity);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await until(
      () =>
        document
          .querySelector('button[aria-label="Send message"]')
          ?.hasAttribute("disabled") === false,
    );
    document
      .querySelector("form")!
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
    await until(
      () =>
        !!button("Review checkout") &&
        bag.textContent!.includes("₹" + price * quantity),
    );
    await click("Review checkout");
    await until(() => !!button("Confirm items"));
    assert(
      content().includes("Simulated ETA") &&
        content().includes("Two confirmations"),
    );
    await click("Confirm items");
    assert(!visited.includes("/api/orders"));
    await click("Confirm above");
    await until(() => !!button("Place order"));
    assert(!visited.includes("/api/orders"));
    await click("Place order");
    await until(() => !!button("Track order"));
    const id = content().match(/[a-f0-9-]{36}/)?.[0];
    assert(id && content().includes("PLACED"));
    await click("Track order");
    await until(
      () => !!button("Track order") && visited.includes("/api/orders/" + id),
    );
    assert(content().includes(id) && content().includes("PLACED"));
    await click("Cancel order");
    await until(() => content().includes("CANCELLED"));
    if (accounts) {
      await click("Demo");
      await click("Log out");
      await until(() => !!button("Sign in / Profile"));
      assert(
        !content().includes("browser@example.test") &&
          !content().includes(id) &&
          !document.querySelector(".messages"),
      );
    }
    assert.equal(visited.filter((p) => p === "/api/orders").length, 1);
    console.log(
      "React verified",
      quantity,
      "x",
      price,
      "=",
      price * quantity,
      "INR. Both approvals, one order, returned ID, tracking and cancellation passed.",
    );
  } finally {
    globalThis.fetch = original;
    await window.happyDOM.close();
  }
}
