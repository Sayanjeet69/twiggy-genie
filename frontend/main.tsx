import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { Status } from "../shared/status.js";
import "./style.css";
function Service({
  name,
  path,
  expected,
}: {
  name: string;
  path: string;
  expected: Status["status"];
}) {
  const [state, setState] = useState("Checking");
  useEffect(() => {
    fetch("/api/" + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    })
      .then(async (r) =>
        setState(
          r.ok && (await r.json()).status === expected
            ? "Online"
            : "Unavailable",
        ),
      )
      .catch(() => setState("Unavailable"));
  }, [path, expected]);
  return (
    <div className="flex justify-between border-t border-stone-200 py-4">
      <dt>{name}</dt>
      <dd
        aria-live="polite"
        className={
          state === "Online"
            ? "text-emerald-800"
            : state === "Checking"
              ? "text-stone-500"
              : "text-red-800"
        }
      >
        {state}
      </dd>
    </div>
  );
}
function App() {
  return (
    <main className="min-h-screen grid place-items-center bg-orange-50 px-6 text-stone-900">
      <section className="w-full max-w-md">
        <h1 className="text-5xl font-bold tracking-tight">
          Twiggy <span className="text-orange-700">Genie</span>
        </h1>
        <h2 className="mt-10 mb-4 text-sm uppercase tracking-widest text-stone-600">
          Service status
        </h2>
        <dl className="font-medium">
          <Service name="API" path="health" expected="ok" />
          <Service name="Database" path="ready" expected="ready" />
        </dl>
        <button
          onClick={() => location.reload()}
          className="mt-5 cursor-pointer rounded-full bg-stone-900 px-5 py-3 text-sm text-white hover:bg-orange-800"
        >
          Check again
        </button>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
