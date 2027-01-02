export type PlaceKind = "event" | "spot" | "food";

export type PlaceSource = "tourism-event" | "culture-event" | "tourism-spot" | "tourism-food" | "google-food" | "sample";

/** 統一後的活動／景點格式，前端與行程引擎都只認這個格式。 */
export interface Place {
  id: string;
  source: PlaceSource;
  kind: PlaceKind;
  name: string;
  description: string;
  county: string;
  address: string;
  lat: number;
  lon: number;
  /** 活動開始與結束（ISO 字串，景點沒有） */
  start?: string;
  end?: string;
  /** 原始的開放時間文字，例如「09:00-17:00」 */
  openHours?: string;
  categories: string[];
  free?: boolean;
  /** 門票說明明確寫了要付費 */
  paid?: boolean;
  /** 原始的門票／費用說明文字 */
  feeInfo?: string;
  image?: string;
  url?: string;
  /** Google 地圖評分（1–5）與評論數，美食用來排人氣 */
  rating?: number;
  ratingCount?: number;
  /** 建議停留分鐘數 */
  visitMinutes?: number;
}

export type TravelMode = "driving" | "walking" | "cycling";

/** 行程中的一站，時間一律以「當天 0 點起算的分鐘數」表示 */
export interface Stop {
  id: string;
  lat: number;
  lon: number;
  stay: number;
  open: number;
  close: number;
}

export interface ScheduledStop {
  id: string;
  arrive: number;
  start: number;
  end: number;
  wait: number;
  /** 超過關門時間的分鐘數，0 代表準時 */
  late: number;
  travelFromPrev: number;
  /** 智慧排行程：到這一站之前先用餐 */
  mealBefore?: { label: string; start: number; end: number };
  /** 智慧排行程：這一餐就在這一站吃（夜市、市場） */
  mealHere?: string;
}

export interface Plan {
  order: string[];
  schedule: ScheduledStop[];
  totalTravel: number;
  finish: number;
  totalLate: number;
  /** 智慧排行程：最後一站之後的用餐 */
  mealAfter?: { label: string; start: number; end: number };
}

/** matrix[i][j] = 第 i 點到第 j 點的交通分鐘數；第 0 點是出發地 */
export type Matrix = number[][];
