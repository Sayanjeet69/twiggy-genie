import type { WeatherNote } from "../shared/genie.js";

const ideas = {
  rain: "Something warm for this rainy weather",
  hot: "Something light for this heat",
  cool: "Something warm for this cool weather",
  mild: undefined,
};
export const weatherIdea = (now: WeatherNote) => ideas[now.condition];

/** One quiet line. Its licence asks for the source next to the reading. */
export function Weather({ now }: { now: WeatherNote }) {
  const time = new Date(now.observedAt).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  return (
    <p
      className="weather"
      role="note"
      aria-label={`Weather in ${now.city} at ${time}: ${now.temperature} degrees, ${now.label}. Source ${now.source}`}
    >
      <b>
        {now.city} · {now.temperature}°C · {now.label}
      </b>
      <span>
        Weather by{" "}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noreferrer noopener"
        >
          {now.source}
        </a>{" "}
        (CC BY 4.0), {time}
      </span>
    </p>
  );
}
