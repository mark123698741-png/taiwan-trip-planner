/**
 * 每日資料匯入：下載觀光署活動、景點、餐飲與文化部藝文活動，轉成統一格式後寫入 public/data/places.json。
 * 用法：npm run import-data
 * 這三個來源都是政府開放資料，免費、免金鑰（政府資料開放授權條款第 1 版）。
 */
import { writeFile, mkdir } from "node:fs/promises";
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
const culture = await step("文化部藝文活動", async () => {
  const data = await fetchJson(SOURCES.cultureEvents);
  return (Array.isArray(data) ? data : findRecords(data, "UID")).flatMap((r) => fromCultureEvent(r as Record<string, unknown>));
});

const all = dedupe([...events, ...culture].filter(notEnded)).concat(spots, food).filter((p) => p.county);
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
