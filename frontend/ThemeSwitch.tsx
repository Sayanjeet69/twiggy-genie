import { useState } from "react";
import { Icon } from "./Art.js";

export function ThemeSwitch() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    try {
      window.localStorage.setItem("twiggy-theme", next);
    } catch {
      // The theme still works in this tab without access to storage.
    }
  }
  return (
    <button
      className="theme-switch"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}
