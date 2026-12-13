import { fitScore, groupOf, reasonsFor, stayFor, traitsOf, type Audience, type Trait } from "./audience.ts";
import { estimateMinutes, haversineKm } from "./geo.ts";
import type { Place, Plan, TravelMode } from "./types.ts";
import { parseOpenHours } from "./time.ts";
import { windowFor } from "./windows.ts";

/**
 * 智慧排行程：選半日／一日與客群，從當天當地的景點與活動中自動挑出幾個點並排好時間。
 * 做法：
 * 1. 依客群算每個地點的適合度（audience.ts），不適合的直接排除（例如長者不排登山古道）。
 * 2. 選一個離出發地不遠、分數高的地點當第一站，接著每次挑「分數高、離上一站近、時間塞得下」的地點。
 * 3. 挑好後把順序窮舉一遍（最多 6 站），找最早結束、不超過開放時間的順序，並在中午／傍晚插入用餐時間。
 */

export type Duration = "morning" | "afternoon" | "evening" | "full";

export const DURATIONS: { value: Duration; label: string }[] = [
  { value: "morning", label: "上午半日" },
  { value: "afternoon", label: "下午半日" },
  { value: "evening", label: "傍晚到晚上" },
  { value: "full", label: "一日遊" },
];

interface Meal {
  label: string;
  /** 最早可以開始用餐的時間 */
  from: number;
  /** 最晚要吃完的時間，超過就硬插 */
  to: number;
  minutes: number;
}

export interface Profile {
  start: number;
  end: number;
  maxStops: number;
  /** 兩站之間最多可接受的交通分鐘數 */
  hopLimit: number;
  meals: Meal[];
}

const h = (hh: number, mm = 0) => hh * 60 + mm;

export function profileFor(duration: Duration, audience: Audience): Profile {
  const elder = audience === "elder";
  const hopLimit = { family: 25, elder: 20, couple: 30, friends: 35 }[audience];
  const lunch: Meal = { label: "午餐", from: h(11, 30), to: h(13, 30), minutes: elder ? 75 : 60 };
  const dinner: Meal = { label: "晚餐", from: h(17, 30), to: h(19, 30), minutes: 60 };
  switch (duration) {
    case "morning":
      return { start: h(9), end: elder ? h(12) : h(12, 30), maxStops: elder ? 2 : 3, hopLimit, meals: [] };
    case "afternoon":
      return { start: elder ? h(14) : h(13, 30), end: elder ? h(17) : h(17, 30), maxStops: elder ? 2 : 3, hopLimit, meals: [] };
    case "evening":
      return { start: h(16, 30), end: elder ? h(20) : h(21, 30), maxStops: elder ? 2 : 3, hopLimit, meals: [dinner] };
    case "full": {
      const end = { family: h(17, 30), elder: h(16, 30), couple: h(21), friends: h(20) }[audience];
      return {
        start: audience === "couple" ? h(10) : h(9),
        end,
        maxStops: elder ? 4 : audience === "family" ? 4 : 5,
        hopLimit,
        meals: end > h(19) ? [lunch, dinner] : [lunch],
      };
    }
  }
}

export interface AutoStop {
  place: Place;
  reasons: string[];
  stay: number;
  travel: number;
  arrive: number;
  start: number;
  end: number;
  wait: number;
  late: number;
  /** 這一站本身就能吃飯（夜市、市場），這一餐就在這裡解決 */
  mealHere?: string;
  /** 這一站之前先用餐 */
  mealBefore?: { label: string; start: number; end: number };
}

export interface AutoPlan {
  audience: Audience;
  duration: Duration;
  start: number;
  end: number;
  stops: AutoStop[];
  /** 最後一站之後才吃的那一餐（例如逛完夜景吃晚餐） */
  mealAfter?: { label: string; start: number; end: number };
  finish: number;
  totalTravel: number;
  tips: string[];
}

interface Cand {
  place: Place;
  traits: Set<Trait>;
  fit: number;
  group: string;
  stay: number;
  open: number;
  close: number;
  coord: [number, number];
  eatery: boolean;
  key: string;
}

interface Sim {
  stops: Omit<AutoStop, "place" | "reasons">[];
  mealAfter?: AutoPlan["mealAfter"];
  finish: number;
  travel: number;
  late: number;
  wait: number;
}

function simulate(order: Cand[], origin: [number, number], mode: TravelMode, p: Profile): Sim {
  let t = p.start;
  let prev = origin;
  let travel = 0;
  let late = 0;
  let waitSum = 0;
  const taken = new Set<Meal>();
  const stops: Sim["stops"] = [];
  for (const c of order) {
    const tr = estimateMinutes(prev, c.coord, mode);
    let mealBefore: AutoStop["mealBefore"];
    let mealHere: string | undefined;
    if (c.eatery) {
      const s0 = Math.max(t + tr, c.open);
      const m = p.meals.find((x) => !taken.has(x) && s0 <= x.to && s0 >= x.from - 45);
      if (m) {
        mealHere = m.label;
        taken.add(m);
      }
    }
    for (const m of p.meals) {
      if (taken.has(m)) continue;
      const wouldEnd = Math.max(t + tr, c.open) + c.stay;
      // 已經到用餐時間，或去下一站會錯過用餐時間，就先吃飯（在上一站附近吃）
      if (t >= m.from || wouldEnd > m.to) {
        const ms = Math.max(t, m.from - 30);
        // 先吃飯會讓這一站來不及（例如快關門），就改成逛完再吃
        if (Math.max(ms + m.minutes + tr, c.open) + c.stay > c.close) continue;
        mealBefore = { label: m.label, start: ms, end: ms + m.minutes };
        t = ms + m.minutes;
        taken.add(m);
        break;
      }
    }
    const arrive = t + tr;
    const start = Math.max(arrive, c.open);
    const end = start + c.stay;
    const l = Math.max(0, end - c.close);
    stops.push({ stay: c.stay, travel: tr, arrive, start, end, wait: start - arrive, late: l, mealBefore, mealHere });
    travel += tr;
    late += l;
    waitSum += start - arrive;
    t = end;
    prev = c.coord;
  }
  let mealAfter: Sim["mealAfter"];
  const rest = p.meals.find((m) => !taken.has(m) && t >= m.from - 60 && t <= m.to + 60);
  if (rest && stops.length) {
    const ms = Math.max(t, rest.from - 30);
    mealAfter = { label: rest.label, start: ms, end: ms + rest.minutes };
    t = ms + rest.minutes;
  }
  return { stops, mealAfter, finish: t, travel, late, wait: waitSum };
}

const cost = (s: Sim, p: Profile) => s.late * 1000 + Math.max(0, s.finish - p.end) * 50 + s.finish + s.travel * 0.5 + s.wait * 0.5;

function permute<T>(a: T[]): T[][] {
  if (a.length <= 1) return [a.slice()];
  const out: T[][] = [];
  a.forEach((x, i) => {
    for (const rest of permute([...a.slice(0, i), ...a.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}

/** 可重現的亂數，讓「換一組」每次結果不同，但同一個 variant 結果固定 */
function rng(seed: number) {
  let x = (seed * 2654435761) >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

const TIPS: Record<Audience, string[]> = {
  family: ["已避開陡峭難走的步道，優先安排親子設施、動物農場與室內展館。", "建議帶換洗衣物與水壺，出發前查一下哺乳室、親子廁所位置。"],
  elder: ["已排除登山、古道與階梯多的景點，每站停留時間拉長、交通距離縮短。", "「提到無障礙」是依景點簡介判斷，輪椅同行請先電話確認。"],
  couple: ["優先安排夕陽、夜景、拍照景點，傍晚的行程會往觀景點與夜市靠。", "熱門夜景點假日人多，建議提早 30 分鐘到卡位。"],
  friends: ["混合拍照景點、美食與自然風景，可以按「換一組」看其他組合。"],
};

const clock = (iso?: string) => {
  const m = iso ? /T(\d{2}):(\d{2})/.exec(iso) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

/**
 * 實際可以去的時段與停留時間：
 * - 有明確場次的表演（5 小時內）：要在開演前到，停留整場。
 * - 沒寫時刻的活動：保守當成 10:00–17:00。
 * - 夜市、夜景沒有開放時間時，當成傍晚以後才去。
 */
export function visitWindow(p: Place, t: Set<Trait>, stay: number): { open: number; close: number; stay: number } | null {
  if (p.kind === "event") {
    const s = clock(p.start);
    const e = clock(p.end);
    if (s == null || e == null || (s === 0 && e === 0)) return { open: 10 * 60, close: 17 * 60, stay };
    const [open, close] = windowFor(p);
    if (close - open <= 5 * 60) {
      const show = Math.min(close - open, 180);
      return show >= 30 ? { open, close: open + show, stay: show } : null;
    }
    return { open, close, stay };
  }
  if (!parseOpenHours(p.openHours)) {
    if (/夜市/.test(p.name)) return { open: 17 * 60, close: 24 * 60, stay };
    if (/夜景|觀星/.test(p.name)) return { open: 17 * 60 + 30, close: 22 * 60 + 30, stay };
  }
  const [open, close] = windowFor(p);
  return { open, close, stay };
}

export function autoPlan(opts: {
  places: Place[];
  audience: Audience;
  duration: Duration;
  origin: [number, number];
  mode: TravelMode;
  /** 0 是最推薦的組合；1、2、3… 換不同的起點與組合 */
  variant?: number;
  /** 不要排進來的地點（例如使用者剛換掉的） */
  exclude?: Set<string>;
}): AutoPlan {
  const { places, audience, duration, origin, mode, variant = 0, exclude } = opts;
  const p = profileFor(duration, audience);
  const rand = rng(variant + 1);
  const evening = duration === "evening" || (duration === "full" && p.end > h(19));

  const cands: Cand[] = [];
  const seenName = new Set<string>();
  for (const pl of places) {
    if (exclude?.has(pl.id)) continue;
    // 「台南：XX觀光工廠」與「XX觀光工廠」視為同一個地點
    const key = pl.name.replace(/^[^：:]{2,4}[：:]/, "").replace(/\s/g, "");
    if (seenName.has(key)) continue;
    const traits = traitsOf(pl);
    let fit = fitScore(pl, traits, audience);
    if (fit == null || fit <= 1) continue;
    const w = visitWindow(pl, traits, stayFor(pl, traits, audience));
    if (!w) continue;
    const { open, close, stay } = w;
    // 要能在今天的時段內完整待完
    if (Math.max(open, p.start) + stay > Math.min(close, p.end + 30)) continue;
    if (evening && open >= 16 * 60) fit += 2;
    else if (duration === "evening" && (traits.has("night") || traits.has("food"))) fit += 1.5;
    else if (!evening && traits.has("night")) fit -= 0.5;
    if (variant > 0) fit += rand() * 1.5;
    seenName.add(key);
    cands.push({ place: pl, traits, fit, group: groupOf(traits), stay, open, close, coord: [pl.lat, pl.lon], eatery: /夜市|市場|小吃|商圈|美食街/.test(pl.name), key });
  }
  cands.sort((a, b) => b.fit - a.fit);

  const empty: AutoPlan = { audience, duration, start: p.start, end: p.end, stops: [], finish: p.start, totalTravel: 0, tips: [] };
  if (!cands.length) return empty;

  // 第一站：分數高、離出發地不要太遠（一日遊超過一小時、半日超過半小時開始扣分）
  const reach = duration === "full" ? 60 : 30;
  const seedScore = (c: Cand) => c.fit - Math.max(0, estimateMinutes(origin, c.coord, mode) - reach) / 5;
  const seeds = cands.slice(0, 80).sort((a, b) => seedScore(b) - seedScore(a)).slice(0, 8);

  let chosen: Cand[] = [seeds[variant % seeds.length]];
  while (chosen.length < p.maxStops) {
    const groups = chosen.map((c) => c.group);
    let best: Cand[] | undefined;
    let bestVal = -Infinity;
    for (const c of cands) {
      if (chosen.includes(c)) continue;
      // 同一個地址的重複資料（200 公尺內）不要排兩次
      if (chosen.some((x) => haversineKm(x.coord, c.coord) < 0.2 || x.key.includes(c.key) || c.key.includes(x.key))) continue;
      // 離目前任一站都太遠就不考慮
      const hops = chosen.map((x) => estimateMinutes(x.coord, c.coord, mode));
      const hop = Math.min(...hops);
      if (hop > p.hopLimit) continue;
      const dup = groups.filter((g) => g === c.group && g !== "other").length;
      // 試著插在每個位置，取最好的位置（夜市這種晚上才開的點自然會插在最後）
      for (let i = 0; i <= chosen.length; i++) {
        const order = [...chosen.slice(0, i), c, ...chosen.slice(i)];
        const sim = simulate(order, origin, mode, p);
        if (sim.late > 0 || sim.finish > p.end + 15) continue;
        const val = c.fit - (hop / p.hopLimit) * 1.5 - dup * 3 - sim.wait / 30 - sim.travel / 60;
        if (val > bestVal) {
          bestVal = val;
          best = order;
        }
      }
    }
    if (!best) break;
    chosen = best;
  }

  // 重新排順序（最多 6 站，720 種）
  let order = chosen;
  if (chosen.length <= 6) {
    let bestCost = Infinity;
    for (const o of permute(chosen)) {
      const c = cost(simulate(o, origin, mode, p), p);
      if (c < bestCost) {
        bestCost = c;
        order = o;
      }
    }
  }
  let sim = simulate(order, origin, mode, p);
  // 排完還是超時就拿掉分數最低的一站
  while (order.length > 1 && (sim.late > 0 || sim.finish > p.end + 30)) {
    const worst = order.reduce((a, b) => (b.fit < a.fit ? b : a));
    order = order.filter((c) => c !== worst);
    sim = simulate(order, origin, mode, p);
  }

  if (sim.late > 0) return empty;

  const tips = [...TIPS[audience]];
  if (evening && audience !== "couple") tips.push("晚上的行程以夜市、夜景與有夜間開放的地點為主。");
  return {
    audience,
    duration,
    start: p.start,
    end: p.end,
    stops: order.map((c, i) => ({ place: c.place, reasons: reasonsFor(c.place, c.traits, audience), ...sim.stops[i] })),
    mealAfter: sim.mealAfter,
    finish: sim.finish,
    totalTravel: sim.travel,
    tips,
  };
}

/** 轉成「我的行程」用的 Plan，套用後可以直接在行程頁看到時間 */
export function toPlan(a: AutoPlan): Plan {
  return {
    order: a.stops.map((s) => s.place.id),
    schedule: a.stops.map((s) => ({
      id: s.place.id,
      arrive: s.arrive,
      start: s.start,
      end: s.end,
      wait: s.wait,
      late: s.late,
      travelFromPrev: s.travel,
      mealBefore: s.mealBefore,
      mealHere: s.mealHere,
    })),
    totalTravel: a.totalTravel,
    finish: a.finish,
    totalLate: a.stops.reduce((x, s) => x + s.late, 0),
    mealAfter: a.mealAfter,
  };
}
