import { DEFAULT_CLOSE, DEFAULT_OPEN, parseOpenHours } from "./time.ts";
import type { Place, Stop } from "./types.ts";

const SPOT_DEFAULT: [number, number] = [8 * 60, 18 * 60];
/** 餐廳沒有營業時間時，預設 11:00–20:30 */
const FOOD_DEFAULT: [number, number] = [11 * 60, 20 * 60 + 30];

function timeOfDay(iso?: string): number | undefined {
  const m = iso ? /T(\d{2}):(\d{2})/.exec(iso) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

/** 活動在某一天的開放時段；資料沒有時刻時用預設 09:00–21:00 */
export function windowFor(p: Place): [number, number] {
  if (p.kind === "spot") return parseOpenHours(p.openHours) ?? SPOT_DEFAULT;
  if (p.kind === "food") return parseOpenHours(p.openHours) ?? FOOD_DEFAULT;
  const open = timeOfDay(p.start);
  const close = timeOfDay(p.end);
  if (open != null && close != null && close > open && !(open === 0 && close === 0)) return [open, close];
  return [DEFAULT_OPEN, DEFAULT_CLOSE];
}

export function isOnDate(p: Place, date: string): boolean {
  if (p.kind !== "event") return true;
  const s = p.start?.slice(0, 10);
  const e = p.end?.slice(0, 10) ?? s;
  return (!s || s <= date) && (!e || e >= date);
}

export function toStop(p: Place, stay: number): Stop {
  const [open, close] = windowFor(p);
  return { id: p.id, lat: p.lat, lon: p.lon, stay, open, close };
}
