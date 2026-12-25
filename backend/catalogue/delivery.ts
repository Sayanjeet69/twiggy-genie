import { centres, type Search } from "./query.js";
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});
// The dataset makes is_open the ordering rule. Listed hours are information only,
// so "outside_hours" is reported to the user but does not block an order.
export function hoursNotice(flag: boolean, hours: string, now: Date) {
  return availability(flag, hours, now) === "outside_hours"
    ? "Outside listed hours (" + hours + " IST)"
    : undefined;
}
export function availability(flag: boolean, hours: string, now: Date) {
  if (!flag) return "source_closed";
  const [start, end] = hours.split("-");
  const time = clock.format(now);
  const open =
    start < end ? time >= start && time < end : time >= start || time < end;
  return start !== end && open ? "open" : "outside_hours";
}
export function distanceKm(
  lat: number,
  lng: number,
  toLat: number,
  toLng: number,
) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((toLat - lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) *
      Math.cos(toLat * rad) *
      Math.sin(((toLng - lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
}
export class LocationError extends Error {}
export function customer(query: Pick<Search, "lat" | "lng" | "city">) {
  if (query.lat === undefined || query.lng === undefined) return null;
  const { lat, lng } = query;
  const city = Object.keys(centres).find((key) => {
    const [x, y] = centres[key as keyof typeof centres];
    return distanceKm(lat, lng, x, y) <= 30;
  });
  if (!city || (query.city && query.city !== city)) throw new LocationError();
  return { lat, lng, city };
}
export function estimate(km: number | null, prep: number, speed: number) {
  if (km === null)
    return {
      kind: "unknown",
      minutes: null,
      distanceKm: null,
      travelMinutes: null,
    };
  const travelMinutes = Math.ceil((km * 60) / speed);
  return {
    kind: "simulated",
    minutes: travelMinutes + prep,
    distanceKm: Number(km.toFixed(2)),
    travelMinutes,
  };
}
