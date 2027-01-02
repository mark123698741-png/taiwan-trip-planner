import { normalizeCounty } from "./counties.ts";
import { haversineKm } from "./geo.ts";
import type { Place } from "./types.ts";

/**
 * 人氣美食：用 Google Places API (New) 的 Text Search 找各縣市的人氣小吃與餐廳，
 * 取得 Google 地圖評分與評論數。
 * Google 的內容最多只能暫存 30 天，所以匯入時每 7 天重新抓一次，並在畫面上標示來源。
 */

export const POPULAR_QUERIES = ["人氣小吃", "人氣餐廳", "在地美食"];
/** 評論數太少的不算人氣店 */
export const MIN_REVIEWS = 100;
export const MIN_RATING = 4.0;

export const PLACES_FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.googleMapsUri",
  "places.primaryTypeDisplayName",
  "places.businessStatus",
].join(",");

export interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  googleMapsUri?: string;
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
}

/** 「星期六: 11:00 – 20:30」→「11:00-20:30」；有多段（午、晚）時取最早開到最晚關 */
export function hoursFromWeekday(desc?: string[]): string | undefined {
  if (!desc?.length) return undefined;
  // 以星期六為代表（旅遊多半是週末）
  const line = desc.find((d) => /星期六|Saturday/.test(d)) ?? desc[0];
  const times = [...line.matchAll(/(\d{1,2}):(\d{2})/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
  if (times.length < 2) return /24 小時|Open 24 hours/.test(line) ? "00:00-23:59" : undefined;
  const open = times[0];
  let close = times[times.length - 1];
  if (close <= open) close = Math.min(close + 24 * 60, 23 * 60 + 59 + 24 * 60);
  const f = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `${f(open)}-${f(close)}`;
}

export function fromGooglePlace(g: GooglePlace, county: string): Place | null {
  const lat = g.location?.latitude;
  const lon = g.location?.longitude;
  const name = g.displayName?.text?.trim();
  if (!g.id || !name || lat == null || lon == null) return null;
  if (g.businessStatus && g.businessStatus !== "OPERATIONAL") return null;
  if ((g.rating ?? 0) < MIN_RATING || (g.userRatingCount ?? 0) < MIN_REVIEWS) return null;
  const address = (g.formattedAddress ?? "").replace(/^\d{3,6}\s*/, "").replace(/^臺灣|^台灣/, "");
  // 搜尋「臺南市 人氣小吃」也可能回傳鄰近縣市的店，以地址為準
  const c = normalizeCounty(address) || county;
  const hours = g.regularOpeningHours?.weekdayDescriptions;
  return {
    id: `gf-${g.id}`,
    source: "google-food",
    kind: "food",
    name,
    description: [g.primaryTypeDisplayName?.text, hours?.length ? `營業時間：${hours.join("；")}` : ""].filter(Boolean).join("．"),
    county: c,
    address,
    lat,
    lon,
    openHours: hoursFromWeekday(hours),
    categories: g.primaryTypeDisplayName?.text ? [g.primaryTypeDisplayName.text] : [],
    url: g.googleMapsUri,
    rating: g.rating,
    ratingCount: g.userRatingCount,
  };
}

const norm = (s: string) => s.replace(/[\s()（）【】\[\]_＿\-－・．.]/g, "").replace(/台/g, "臺");

/**
 * 合併觀光署餐飲與 Google 人氣店：同一家店（150 公尺內且名稱互相包含）把評分補到觀光署那筆，
 * 其他的 Google 人氣店當成新的一筆。
 */
export function mergePopular(tourism: Place[], google: Place[]): Place[] {
  const out = tourism.map((p) => ({ ...p }));
  const seen = new Set<string>();
  for (const g of google) {
    if (seen.has(g.id)) continue;
    seen.add(g.id);
    const gn = norm(g.name);
    const same = out.find(
      (p) => p.kind === "food" && haversineKm([p.lat, p.lon], [g.lat, g.lon]) < 0.15 && (norm(p.name).includes(gn) || gn.includes(norm(p.name))),
    );
    if (same) {
      same.rating = g.rating;
      same.ratingCount = g.ratingCount;
      if (!same.openHours) same.openHours = g.openHours;
      if (!same.url) same.url = g.url;
    } else out.push(g);
  }
  return out;
}

/** 人氣分數：評分越高、評論越多越前面（評論數取對數，避免連鎖店壓過在地小店） */
export function popularity(p: Place): number {
  if (!p.rating || !p.ratingCount) return 0;
  return (p.rating - 3.5) * Math.log10(p.ratingCount);
}

/** 「⭐ 4.5（1,234）」 */
export function ratingLabel(p: Place): string | undefined {
  if (!p.rating) return undefined;
  return `⭐ ${p.rating.toFixed(1)}（${(p.ratingCount ?? 0).toLocaleString("en-US")}）`;
}
