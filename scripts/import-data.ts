/**
 * 每日資料匯入：下載觀光署活動、景點、餐飲與文化部藝文活動，轉成統一格式後寫入 public/data/places.json。
 * 用法：npm run import-data
 * 這三個來源都是政府開放資料，免費、免金鑰（政府資料開放授權條款第 1 版）。
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { COUNTIES } from "../lib/counties.ts";
import { fromGooglePlace, mergePopular, PLACES_FIELDS, POPULAR_QUERIES, type GooglePlace } from "../lib/popular.ts";
import { unzipSync, strFromU8 } from "fflate";
import { dedupe, findRecords, fromCultureEvent, fromTourismEvent, fromTourismRestaurant, fromTourismSpot } from "../lib/normalize.ts";
import type { Place } from "../lib/types.ts";

const SOURCES = {
  tourismEvents: "https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Event-json.zip",
  tourismSpots: "https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Attraction-json.zip",
  tourismFood: "https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Restaurant-json.zip",
  cultureEvents: "https://cloud.culture.tw/frontsite/trans/SearchShowAction.do?method=doFindTypeJ&category=all",
};

async function fetchZipJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const name = Object.keys(files).find((n) => n.toLowerCase().endsWith(".json"));
  if (!name) throw new Error(`${url} 壓縮檔內沒有 JSON`);
  return JSON.parse(strFromU8(files[name]).replace(/^﻿/, ""));
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return JSON.parse((await res.text()).replace(/^﻿/, ""));
}

async function step<T>(label: string, fn: () => Promise<T[]>): Promise<T[]> {
  try {
    const r = await fn();
    console.log(`✓ ${label}：${r.length} 筆`);
    return r;
  } catch (e) {
    console.error(`✗ ${label} 失敗：${(e as Error).message}`);
    return [];
  }
}

const today = new Date().toISOString().slice(0, 10);
const notEnded = (p: Place) => !p.end || p.end.slice(0, 10) >= today;

const events = await step("觀光署活動", async () =>
  findRecords(await fetchZipJson(SOURCES.tourismEvents), "EventName").map(fromTourismEvent).filter((p): p is Place => !!p),
);
const spots = await step("觀光署景點", async () =>
  findRecords(await fetchZipJson(SOURCES.tourismSpots), "AttractionName").map(fromTourismSpot).filter((p): p is Place => !!p),
);
const food = await step("觀光署餐飲（美食）", async () => {
  const rows = findRecords(await fetchZipJson(SOURCES.tourismFood), "RestaurantName");
  if (rows[0]) console.log("餐飲欄位：", Object.keys(rows[0]).join(", "));
  return rows.map(fromTourismRestaurant).filter((p): p is Place => !!p);
});
/**
 * 人氣美食（選用）：有設定 GOOGLE_PLACES_API_KEY 才會抓。
 * 每 7 天才重新抓一次（22 縣市 × 3 個關鍵字 = 66 次／週，約 290 次／月，在 Google 每月 1,000 次免費額度內），
 * 其他天沿用 public/data/popular-food.json。Google 內容最多暫存 30 天，超過就不再使用。
 */
const POPULAR_FILE = "public/data/popular-food.json";
const DAY = 24 * 60 * 60 * 1000;
const popular = await step("Google 人氣美食", async () => {
  let cache: { fetchedAt: string; places: Place[] } | null = null;
  try {
    cache = JSON.parse(await readFile(POPULAR_FILE, "utf8"));
  } catch {
    /* 第一次執行沒有快取 */
  }
  const age = cache ? Date.now() - Date.parse(cache.fetchedAt) : Infinity;
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key || age < 7 * DAY) {
    if (!key) console.log("（沒有設定 GOOGLE_PLACES_API_KEY，跳過 Google 人氣美食）");
    return cache && age < 30 * DAY ? cache.places : [];
  }
  const found: Place[] = [];
  for (const c of COUNTIES) {
    for (const q of POPULAR_QUERIES) {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": PLACES_FIELDS },
        body: JSON.stringify({ textQuery: `${c.name} ${q}`, languageCode: "zh-TW", regionCode: "TW", pageSize: 20, minRating: 4 }),
      });
      if (!res.ok) throw new Error(`Places API ${res.status}：${(await res.text()).slice(0, 200)}`);
      const data = (await res.json()) as { places?: GooglePlace[] };
      for (const g of data.places ?? []) {
        const p = fromGooglePlace(g, c.name);
        if (p) found.push(p);
      }
    }
  }
  await mkdir("public/data", { recursive: true });
  await writeFile(POPULAR_FILE, JSON.stringify({ fetchedAt: new Date().toISOString(), places: found }));
  return found;
});

const culture = await step("文化部藝文活動", async () => {
  const data = await fetchJson(SOURCES.cultureEvents);
  return (Array.isArray(data) ? data : findRecords(data, "UID")).flatMap((r) => fromCultureEvent(r as Record<string, unknown>));
});

const all = dedupe([...events, ...culture].filter(notEnded)).concat(spots, mergePopular(food, popular)).filter((p) => p.county);
if (all.length === 0) {
  console.error("沒有取得任何資料，保留原本的 places.json");
  process.exit(1);
}
await mkdir("public/data", { recursive: true });
await writeFile(
  "public/data/places.json",
  JSON.stringify({ updatedAt: new Date().toISOString(), sample: false, places: all }),
);
console.log(`已寫入 public/data/places.json，共 ${all.length} 筆`);
