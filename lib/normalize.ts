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

/** 代表「入場不用錢」的說法（不含「65歲以上免費」這類只對特定身分免費的說法） */
const FREE_ENTRY =
  /免費(入場|參觀|入園|開放|進入)|無(入場|入園|參觀)費|(免|無)門票|門票免費|無票價|不收(取)?(任何)?費用|不收費|免收費|免購票|無須購票|不需(購票|門票)|票價\s*[:：]?\s*免費|均為免費|自由(參觀|進出|入園)/;
/** 有這些字代表要付門票（即使同時寫了某些身分免費） */
const PAID = /全票|票價\s*[:：]?\s*\$?\d|門票\s*(每人)?\s*\$?\d|入(園|場|廠)(費|券|票)\s*[:：]?\s*(NT)?\$?\d|每人\s*\$?\d+\s*元|^收費/;

/**
 * 判斷是否免費入場：
 * 1. 資料的免費旗標（IsAccessibleForFree）
 * 2. 門票說明寫「免費入場／免門票／無」等，且沒有寫全票、票價金額
 * 3. 沒有門票說明時，看簡介是否明確寫免費入場且沒有票價
 */
export function detectFree(flag: unknown, feeInfo: string, description = ""): true | undefined {
  if (isFree(flag)) return true;
  const fee = feeInfo.trim();
  if (fee) {
    if (/^(無|免費|0元?)[。.]?$/.test(fee)) return true;
    return FREE_ENTRY.test(fee) && !PAID.test(fee) ? true : undefined;
  }
  return FREE_ENTRY.test(description) && !PAID.test(description) && !/\d+\s*元/.test(description) ? true : undefined;
}

/** 門票說明明確寫了要付費（票價、全票、收費等） */
export function detectPaid(feeInfo: string, free: boolean | undefined): true | undefined {
  if (free) return undefined;
  return PAID.test(feeInfo) || /票價|收費|\d+\s*元|\$\s*\d/.test(feeInfo) ? true : undefined;
}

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

function withPaid(p: Place): Place {
  const paid = detectPaid(p.feeInfo ?? "", p.free);
  return paid ? { ...p, paid } : p;
}

export function fromTourismEvent(r: Raw): Place | null {
  const lat = num(r.PositionLat);
  const lon = num(r.PositionLon);
  if (!isValidTaiwanCoord(lat, lon)) return null;
  const address = addressOf(r.PostalAddress);
  return withPaid({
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
    free: detectFree(r.IsAccessibleForFree, str(r.FeeInfo), stripHtml(str(r.Description))),
    feeInfo: str(r.FeeInfo).slice(0, 300) || undefined,
    image: first(r.Images, (x) => str((x as Raw)?.URL ?? x)) || undefined,
    url: str(r.WebsiteURL) || undefined,
  });
}

export function fromTourismSpot(r: Raw): Place | null {
  const lat = num(r.PositionLat);
  const lon = num(r.PositionLon);
  if (!isValidTaiwanCoord(lat, lon)) return null;
  const address = addressOf(r.PostalAddress);
  const visit = num(r.VisitDuration);
  return withPaid({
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
    free: detectFree(r.IsAccessibleForFree, str(r.FeeInfo), stripHtml(str(r.Description))),
    feeInfo: str(r.FeeInfo).slice(0, 300) || undefined,
    image: first(r.Images, (x) => str((x as Raw)?.URL ?? x)) || undefined,
    url: str(r.WebsiteURL) || undefined,
    visitMinutes: Number.isFinite(visit) && visit > 0 ? visit : undefined,
  });
}

/** 觀光署餐飲（全台美食）：欄位與景點相同的 v2.0 格式，名稱欄位是 RestaurantName */
export function fromTourismRestaurant(r: Raw): Place | null {
  const lat = num(r.PositionLat);
  const lon = num(r.PositionLon);
  if (!isValidTaiwanCoord(lat, lon)) return null;
  const name = str(r.RestaurantName ?? r.Name);
  if (!name) return null;
  const address = addressOf(r.PostalAddress ?? r.Address);
  return {
    id: `tf-${str(r.RestaurantID ?? r.ID) || `${lat.toFixed(5)},${lon.toFixed(5)}`}`,
    source: "tourism-food",
    kind: "food",
    name,
    description: stripHtml(str(r.Description)).slice(0, 300),
    county: normalizeCounty(str(r.LocatedCities ?? r.City)) || normalizeCounty(address),
    address,
    lat,
    lon,
    openHours: openHoursOf(r),
    categories: readableClasses(r.RestaurantClasses ?? r.Class),
    image: first(r.Images, (x) => str((x as Raw)?.URL ?? x)) || undefined,
    url: str(r.WebsiteURL) || undefined,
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
      paid: str(s.onSales) === "Y" ? true : undefined,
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
