import { z } from "zod";
import type { WeatherNote } from "../../shared/genie.js";
import { centres } from "./query.js";

// Current weather for the six supported cities, from Open-Meteo. Only a city's
// public centre leaves this process: never an address, an identity or a message.
// Weather is a hint for ranking. Nothing may fail or wait long because of it.

export type City = keyof typeof centres;
export type Weather = WeatherNote & { city: City; precipitation: number };
/** The current reading, or nothing when it is unknown. It never rejects. */
export type WeatherSource = (city: City) => Promise<Weather | undefined>;

const minute = 60000;
const fresh = 15 * minute;
/** After a failure, one new attempt is enough. */
const pause = 2 * minute;
const oldest = 60 * minute;
const response = z.object({
  current: z.object({
    time: z.number(),
    // Wider than any Indian record, but narrow enough to refuse a broken value.
    temperature_2m: z.number().min(-30).max(60),
    precipitation: z.number().min(0).max(500),
    weather_code: z.number().optional().catch(undefined),
  }),
});
// Our own words for the WMO codes. Provider text is never shown or read by Genie.
const labels: Record<number, string> = {
  0: "Clear",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  80: "Light showers",
  81: "Showers",
  82: "Heavy showers",
  95: "Thunderstorm",
  96: "Thunderstorm",
  99: "Thunderstorm",
};
const wet = (code = 0) => code >= 51 && code in labels;

export function weatherService(
  request: typeof fetch = fetch,
  clock = Date.now,
  timeout = 2000,
): WeatherSource {
  // One entry per city, so it holds six at most. A shared promise joins
  // simultaneous requests into one.
  const cache = new Map<
    City,
    { until: number; value: Promise<Weather | undefined> }
  >();
  const current = (at: number) => Math.abs(clock() - at) <= oldest;
  async function read(city: City): Promise<Weather | undefined> {
    const [latitude, longitude] = centres[city];
    const query = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: "temperature_2m,precipitation,weather_code",
      timeformat: "unixtime",
    });
    try {
      const reply = await request(
        "https://api.open-meteo.com/v1/forecast?" + query,
        { signal: AbortSignal.timeout(timeout), redirect: "error" },
      );
      if (!reply.ok) return;
      const now = response.parse(await reply.json()).current;
      const observed = now.time * 1000;
      if (!current(observed)) return;
      const code = now.weather_code;
      const rain = now.precipitation > 0 || wet(code);
      const condition = rain
        ? "rain"
        : now.temperature_2m >= 32
          ? "hot"
          : now.temperature_2m <= 18
            ? "cool"
            : "mild";
      return {
        city,
        temperature: Math.round(now.temperature_2m),
        condition,
        label:
          rain && !wet(code)
            ? "Light rain"
            : (labels[code ?? -1] ??
              condition[0].toUpperCase() + condition.slice(1)),
        precipitation: now.precipitation,
        observedAt: new Date(observed).toISOString(),
        source: "Open-Meteo",
      };
    } catch {
      return;
    }
  }
  return async (city) => {
    if (!Object.hasOwn(centres, city)) return;
    let entry = cache.get(city);
    if (!entry || entry.until <= clock()) {
      const next = { until: clock() + fresh, value: read(city) };
      cache.set(city, next);
      entry = next;
      if (!(await next.value))
        next.until = Math.min(next.until, clock() + pause);
    }
    const value = await entry.value;
    return value && current(Date.parse(value.observedAt)) ? value : undefined;
  };
}
