import { normalizeCounty } from "./counties.ts";
import type { Place } from "./types.ts";

/**
 * 把各資料來源的原始 JSON 轉成統一的 Place。
 * 觀光署 v2.0 欄位依 data.gov.tw 7777／7778 的欄位說明；
 * 巢狀欄位的子結構未在公開說明中列出，所以這裡用寬鬆的方式讀取。
 */

type Raw = Record<string, unknown>;

const str = (v: unknown): string => {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join("、");
  if (typeof v === "object") {
    const o = v as Raw;
    for (const k of ["Name", "Text", "Value", "URL", "Url", "City", "Description"]) if (o[k]) return str(o[k]);
  }
  return "";
};

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(str(v));
  return Number.isFinite(n) ? n : NaN;
};

const first = <T>(v: unknown, pick: (x: unknown) => T): T | undefined => {
  if (Array.isArray(v)) return v.length ? pick(v[0]) : undefined;
  return v == null ? undefined : pick(v);
};

const list = (v: unknown): string[] => {
  if (!v) return [];
  if (Array.isArray(v)) return v.map(str).filter(Boolean);
  return str(v).split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
};

/** IsAccessibleForFree 依標準是布林（0/1），實際資料可能是數字、字串或布林 */
const isFree = (v: unknown): true | undefined => (v === true || v === 1 || v === "1" || v === "true" ? true : undefined);

/** 觀光署的分類是數字代碼，代碼表尚未取得前先不顯示數字，避免畫面出現「109」這種分類 */
const readableClasses = (v: unknown): string[] => list(v).filter((c) => !/^\d+$/.test(c));

/** 從 ServiceTimes（結構化開放時段）組出「HH:MM-HH:MM」，沒有就用文字說明 */
function openHoursOf(r: Raw): string | undefined {
  const text = str(r.ServiceTimeInfo);
  const times = Array.isArray(r.ServiceTimes) ? (r.ServiceTimes as Raw[]) : r.ServiceTimes ? [r.ServiceTimes as Raw] : [];
  const t = times.find((x) => x && x.StartTime && x.EndTime);
  if (t) {
    const hhmm = (x: unknown) => str(x).slice(0, 5);
    const range = `${hhmm(t.StartTime)}-${hhmm(t.EndTime)}`;
    return text && !text.includes(range) ? `${range}（${text}）` : range;
  }
  return text || undefined;
}

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

function addressOf(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  const o = (Array.isArray(v) ? v[0] : v) as Raw;
  if (!o) return "";
  return [o.ZipCode, o.City, o.Town, o.StreetAddress].map(str).filter(Boolean).join("") || str(o);
}

function isValidTaiwanCoord(lat: number, lon: number) {
  return lat > 21 && lat < 27 && lon > 118 && lon < 123;
}

/** 在任意巢狀 JSON 中找出「物件陣列」，並且元素含有指定欄位 */
export function findRecords(root: unknown, keyHint: string): Raw[] {
  const stack: unknown[] = [root];
  while (stack.length) {
    const cur = stack.pop();
    if (Array.isArray(cur)) {
      if (cur.length && typeof cur[0] === "object" && cur[0] && keyHint in (cur[0] as Raw)) return cur as Raw[];
      stack.push(...cur);
    } else if (cur && typeof cur === "object") {
      stack.push(...Object.values(cur as Raw));
    }
  }
  return [];
}

export function fromTourismEvent(r: Raw): Place | null {
  const lat = num(r.PositionLat);
  const lon = num(r.PositionLon);
  if (!isValidTaiwanCoord(lat, lon)) return null;
  const address = addressOf(r.PostalAddress);
  return {
    id: `te-${str(r.EventID)}`,
    source: "tourism-event",
    kind: "event",
    name: str(r.EventName),
    description: stripHtml(str(r.Description)).slice(0, 400),
    county: normalizeCounty(str(r.LocatedCities)) || normalizeCounty(address),
    address,
    lat,
    lon,
    start: str(r.StartDateTime) || undefined,
    end: str(r.EndDateTime) || undefined,
    categories: readableClasses(r.EventClasses),
    free: isFree(r.IsAccessibleForFree),
    feeInfo: str(r.FeeInfo).slice(0, 300) || undefined,
    image: first(r.Images, (x) => str((x as Raw)?.URL ?? x)) || undefined,
    url: str(r.WebsiteURL) || undefined,
  };
}

export function fromTourismSpot(r: Raw): Place | null {
  const lat = num(r.PositionLat);
  const lon = num(r.PositionLon);
  if (!isValidTaiwanCoord(lat, lon)) return null;
  const address = addressOf(r.PostalAddress);
  const visit = num(r.VisitDuration);
  return {
    id: `ts-${str(r.AttractionID)}`,
    source: "tourism-spot",
    kind: "spot",
    name: str(r.AttractionName),
    description: stripHtml(str(r.Description)).slice(0, 400),
    county: normalizeCounty(str(r.LocatedCities)) || normalizeCounty(address),
    address,
    lat,
    lon,
    openHours: openHoursOf(r),
    categories: readableClasses(r.AttractionClasses),
    free: isFree(r.IsAccessibleForFree),
    feeInfo: str(r.FeeInfo).slice(0, 300) || undefined,
    image: first(r.Images, (x) => str((x as Raw)?.URL ?? x)) || undefined,
    url: str(r.WebsiteURL) || undefined,
    visitMinutes: Number.isFinite(visit) && visit > 0 ? visit : undefined,
  };
}

/** 文化部藝文活動：一個活動可能有多個場次（showInfo），每個場次各自一筆 */
export function fromCultureEvent(r: Raw): Place[] {
  const shows = Array.isArray(r.showInfo) ? (r.showInfo as Raw[]) : [];
  const out: Place[] = [];
  shows.forEach((s, i) => {
    const lat = num(s.latitude);
    const lon = num(s.longitude);
    if (!isValidTaiwanCoord(lat, lon)) return;
    const address = str(s.location);
    out.push({
      id: `ce-${str(r.UID)}-${i}`,
      source: "culture-event",
      kind: "event",
      name: str(r.title),
      description: stripHtml(str(r.descriptionFilterHtml)).slice(0, 400),
      county: normalizeCounty(address),
      address: [str(s.locationName), address].filter(Boolean).join("．"),
      lat,
      lon,
      start: toIso(str(s.time)) ?? toIso(str(r.startDate)),
      end: toIso(str(s.endTime)) ?? toIso(str(r.endDate)),
      categories: [cultureCategory(str(r.category))],
      free: str(s.onSales) === "N" ? true : undefined,
      image: str(r.imageUrl ?? r.imageURL) || undefined,
      url: str(r.sourceWebPromote) || undefined,
    });
  });
  return out;
}

function toIso(s: string): string | undefined {
  if (!s) return undefined;
  const d = s.replace(/\//g, "-").replace(" ", "T");
  return Number.isNaN(Date.parse(d)) ? undefined : d;
}

const CULTURE_CATEGORY: Record<string, string> = {
  "1": "音樂", "2": "戲劇", "3": "舞蹈", "4": "親子", "5": "獨立音樂", "6": "展覽",
  "7": "講座", "8": "電影", "11": "綜藝", "13": "競賽", "14": "徵選", "15": "其他",
  "17": "演唱會", "19": "研習課程",
};
const cultureCategory = (c: string) => CULTURE_CATEGORY[c] ?? "藝文";

/** 依名稱 + 距離 + 日期去除兩個來源的重複活動 */
export function dedupe(places: Place[]): Place[] {
  const seen = new Map<string, Place>();
  for (const p of places) {
    const key = `${p.kind}|${p.name.replace(/\s/g, "")}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}|${(p.start ?? "").slice(0, 10)}`;
    if (!seen.has(key)) seen.set(key, p);
  }
  return [...seen.values()];
}
