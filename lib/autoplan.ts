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

/** 費用：all 不限、free 只排確定免費、notPaid 免費＋未標示費用（避開明確要門票的） */
export type FeeFilter = "all" | "free" | "notPaid";

export const FEES: { value: FeeFilter; label: string }[] = [
  { value: "all", label: "費用不限" },
  { value: "notPaid", label: "免費＋未標示" },
  { value: "free", label: "只排免費" },
];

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
  /** 使用者自己勾選的行程：吃飯優先，就算後面的站會晚一點也要排用餐 */
  mealsFirst?: boolean;
}

const h = (hh: number, mm = 0) => hh * 60 + mm;

/**
 * 多個客群同行（例如親子＋長者的三代同堂）：時段取交集、站數與交通距離取最保守的，
 * 用餐時間取最長的，讓每個人都走得動。
 */
export function profileFor(duration: Duration, audience: Audience | Audience[]): Profile {
  const list = Array.isArray(audience) ? audience : [audience];
  if (!list.length) return profileFor(duration, "friends");
  const ps = list.map((a) => singleProfile(duration, a));
  const start = Math.max(...ps.map((x) => x.start));
  const end = Math.min(...ps.map((x) => x.end));
  const meals = ps
    .flatMap((x) => x.meals)
    .filter((m) => m.from < end)
    .reduce<Meal[]>((acc, m) => {
      const same = acc.find((x) => x.label === m.label);
      if (!same) acc.push({ ...m });
      else same.minutes = Math.max(same.minutes, m.minutes);
      return acc;
    }, []);
  return {
    start,
    end,
    maxStops: Math.min(...ps.map((x) => x.maxStops)),
    hopLimit: Math.min(...ps.map((x) => x.hopLimit)),
    meals,
  };
}

function singleProfile(duration: Duration, audience: Audience): Profile {
  const elder = audience === "elder";
  const hopLimit = { family: 25, elder: 20, couple: 30, friends: 35, foodie: 25 }[audience];
  const half = audience === "foodie" ? 4 : elder ? 2 : 3;
  const lunch: Meal = { label: "午餐", from: h(11, 30), to: h(13, 30), minutes: elder ? 75 : 60 };
  const dinner: Meal = { label: "晚餐", from: h(17, 30), to: h(19, 30), minutes: 60 };
  switch (duration) {
    case "morning":
      return { start: h(9), end: elder ? h(12) : h(12, 30), maxStops: half, hopLimit, meals: [] };
    case "afternoon":
      return { start: elder ? h(14) : h(13, 30), end: elder ? h(17) : h(17, 30), maxStops: half, hopLimit, meals: [] };
    case "evening":
      return { start: h(16, 30), end: elder ? h(20) : h(21, 30), maxStops: half, hopLimit, meals: [dinner] };
    case "full": {
      const end = { family: h(17, 30), elder: h(16, 30), couple: h(21), friends: h(20), foodie: h(20, 30) }[audience];
      return {
        start: audience === "couple" || audience === "foodie" ? h(10) : h(9),
        end,
        maxStops: elder ? 4 : audience === "family" ? 4 : audience === "foodie" ? 6 : 5,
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
  mealBefore?: MealBlock;
}

export interface MealBlock {
  label: string;
  start: number;
  end: number;
  /** 推薦的用餐地點（開啟「排入美食」時才有） */
  place?: Place;
}

export interface AutoPlan {
  audiences: Audience[];
  duration: Duration;
  start: number;
  end: number;
  stops: AutoStop[];
  /** 最後一站之後才吃的那一餐（例如逛完夜景吃晚餐） */
  mealAfter?: MealBlock;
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
  /** 行程期間應該吃卻沒排到的餐數 */
  missed: number;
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
      // 用餐時間已經過了很久（行程排太滿），這一餐就不硬排，改在摘要提醒
      if (t > m.to + 60) continue;
      const wouldEnd = Math.max(t + tr, c.open) + c.stay;
      // 已經到用餐時間，或去下一站會錯過用餐時間，就先吃飯（在上一站附近吃）
      if (t >= m.from || wouldEnd > m.to) {
        const ms = Math.max(t, m.from - 30);
        // 先吃飯會讓這一站來不及（例如快關門），就改成逛完再吃
        // （已經超過用餐時間就一定要吃，寧可這一站晚一點）
        if (!p.mealsFirst && t <= m.to && Math.max(ms + m.minutes + tr, c.open) + c.stay > c.close) continue;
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
  const missed = p.meals.filter((m) => !taken.has(m) && m !== rest && m.from < t).length;
  return { stops, mealAfter, finish: t, travel, late, wait: waitSum, missed };
}

const cost = (s: Sim, p: Profile) => s.missed * 300 + s.late * 1000 + Math.max(0, s.finish - p.end) * 50 + s.finish + s.travel * 0.5 + s.wait * 0.5;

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
  foodie: ["以觀光署收錄的在地餐廳、小吃與伴手禮名店為主，搭配夜市與老街；營業時間常變動，出發前請先確認。"],
};

/** 可以在這裡吃正餐的地方：餐廳（伴手禮店除外）、夜市、市場、小吃街 */
export function isEatery(p: Place): boolean {
  if (p.kind === "food") return !/伴手禮|禮盒|蛋糕|烘焙|麵包|餅|酥|糕|食品|飲料|飲品|手搖|茶飲|咖啡|甜點|冰品|冰菓|冰店|豆花|布丁|蜜餞|酒莊|酒廠/.test(p.name);
  return /夜市|市場|小吃|商圈|美食街/.test(p.name);
}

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
  /** 可以複選，例如親子＋長者同行 */
  audiences: Audience[];
  fee?: FeeFilter;
  duration: Duration;
  origin: [number, number];
  mode: TravelMode;
  /** 0 是最推薦的組合；1、2、3… 換不同的起點與組合 */
  variant?: number;
  /** 不要排進來的地點（例如使用者剛換掉的） */
  exclude?: Set<string>;
}): AutoPlan {
  const { places, duration, origin, mode, variant = 0, exclude, fee = "all" } = opts;
  const audiences: Audience[] = opts.audiences.length ? [...new Set(opts.audiences)] : ["friends"];
  const p = profileFor(duration, audiences);
  const rand = rng(variant + 1);
  const evening = duration === "evening" || (duration === "full" && p.end > h(19));

  const cands: Cand[] = [];
  const seenName = new Set<string>();
  for (const pl of places) {
    if (exclude?.has(pl.id)) continue;
    if (fee === "free" && !pl.free) continue;
    if (fee === "notPaid" && pl.paid) continue;
    // 「台南：XX觀光工廠」與「XX觀光工廠」視為同一個地點
    const key = pl.name.replace(/^[^：:]{2,4}[：:]/, "").replace(/\s/g, "");
    if (seenName.has(key)) continue;
    const traits = traitsOf(pl);
    // 每個客群都要能接受（任一個排除就不排），分數取平均，再參考最不適合的那一群
    const fits = audiences.map((a) => fitScore(pl, traits, a));
    if (fits.some((f) => f == null)) continue;
    const nums = fits as number[];
    let fit = nums.reduce((x, y) => x + y, 0) / nums.length + 0.3 * (Math.min(...nums) - Math.max(...nums));
    if (fit <= 1) continue;
    const w = visitWindow(pl, traits, Math.max(...audiences.map((a) => stayFor(pl, traits, a))));
    if (!w) continue;
    const { open, close, stay } = w;
    // 要能在今天的時段內完整待完
    if (Math.max(open, p.start) + stay > Math.min(close, p.end + 30)) continue;
    if (evening && open >= 16 * 60) fit += 2;
    else if (duration === "evening" && (traits.has("night") || traits.has("food"))) fit += 1.5;
    else if (!evening && traits.has("night")) fit -= 0.5;
    if (variant > 0) fit += rand() * 1.5;
    seenName.add(key);
    cands.push({ place: pl, traits, fit, group: groupOf(traits), stay, open, close, coord: [pl.lat, pl.lon], eatery: isEatery(pl), key });
  }
  cands.sort((a, b) => b.fit - a.fit);

  const empty: AutoPlan = { audiences, duration, start: p.start, end: p.end, stops: [], finish: p.start, totalTravel: 0, tips: [] };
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

  const tips = audiences.flatMap((a) => TIPS[a]);
  if (audiences.length > 1) tips.unshift("多個客群同行：只排大家都適合的地點，時間、站數與步行量以最需要照顧的人為準。");
  if (fee === "free") tips.push("只排確定免費的地點；用餐、停車等費用另計。");
  if (fee === "notPaid") tips.push("已避開寫明要門票的地點，但「未標示費用」的地點仍可能收費，可點地點看門票說明。");
  if (evening && !audiences.includes("couple")) tips.push("晚上的行程以夜市、夜景與有夜間開放的地點為主。");
  return {
    audiences,
    duration,
    start: p.start,
    end: p.end,
    stops: order.map((c, i) => ({ place: c.place, reasons: [...new Set(audiences.flatMap((a) => reasonsFor(c.place, c.traits, a)))].slice(0, 4), ...sim.stops[i] })),
    mealAfter: sim.mealAfter,
    finish: sim.finish,
    totalTravel: sim.travel,
    tips,
  };
}

/**
 * 轉成「我的行程」用的 Plan，套用後可以直接在行程頁看到時間。
 * 有推薦餐廳的用餐時段會變成行程中的一站，沒有的保留成「用餐時間」提示。
 */
export function toPlan(a: AutoPlan): Plan & { stays: { id: string; stay: number }[] } {
  const schedule: Plan["schedule"] = [];
  const stays: { id: string; stay: number }[] = [];
  const mealStop = (m: MealBlock) => {
    schedule.push({ id: m.place!.id, arrive: m.start, start: m.start, end: m.end, wait: 0, late: 0, travelFromPrev: 0, mealHere: m.label });
    stays.push({ id: m.place!.id, stay: m.end - m.start });
  };
  for (const s of a.stops) {
    if (s.mealBefore?.place) mealStop(s.mealBefore);
    schedule.push({
      id: s.place.id,
      arrive: s.arrive,
      start: s.start,
      end: s.end,
      wait: s.wait,
      late: s.late,
      travelFromPrev: s.travel,
      mealBefore: s.mealBefore && !s.mealBefore.place ? s.mealBefore : undefined,
      mealHere: s.mealHere,
    });
    stays.push({ id: s.place.id, stay: s.stay });
  }
  if (a.mealAfter?.place) mealStop(a.mealAfter);
  return {
    order: schedule.map((s) => s.id),
    schedule,
    stays,
    totalTravel: a.totalTravel,
    finish: a.finish,
    totalLate: a.stops.reduce((x, s) => x + s.late, 0),
    mealAfter: a.mealAfter && !a.mealAfter.place ? a.mealAfter : undefined,
  };
}

/* ───────────── 複選客群：各自推薦，使用者勾選後再排時間 ───────────── */

/** 每個客群各自排一份推薦（使用者可以從所有推薦裡勾選想去的） */
export function suggestByAudience(opts: Parameters<typeof autoPlan>[0]): { audience: Audience; plan: AutoPlan }[] {
  const list: Audience[] = opts.audiences.length ? [...new Set(opts.audiences)] : ["friends"];
  return list.map((a) => ({ audience: a, plan: autoPlan({ ...opts, audiences: [a] }) }));
}

/** 勾選排程用的時段：取所有客群的聯集（最早開始到最晚結束），因為最後去哪裡由使用者決定 */
export function unionProfile(duration: Duration, audiences: Audience[]): Profile {
  const ps = (audiences.length ? audiences : (["friends"] as Audience[])).map((a) => singleProfile(duration, a));
  const end = Math.max(...ps.map((x) => x.end));
  const meals = ps
    .flatMap((x) => x.meals)
    .reduce<Meal[]>((acc, m) => {
      const same = acc.find((x) => x.label === m.label);
      if (!same) acc.push({ ...m });
      else same.minutes = Math.max(same.minutes, m.minutes);
      return acc;
    }, []);
  return { start: Math.min(...ps.map((x) => x.start)), end, maxStops: 99, hopLimit: 999, meals, mealsFirst: true };
}

/** 依交通與時間窗排出最好的順序：7 站以內窮舉，超過用插入法加上搬移改善 */
function bestOrder(cands: Cand[], origin: [number, number], mode: TravelMode, p: Profile): Cand[] {
  const costOf = (o: Cand[]) => cost(simulate(o, origin, mode, p), p);
  if (cands.length <= 7) {
    let best = cands;
    let bestCost = Infinity;
    for (const o of permute(cands)) {
      const c = costOf(o);
      if (c < bestCost) {
        bestCost = c;
        best = o;
      }
    }
    return best;
  }
  let order: Cand[] = [];
  for (const c of [...cands].sort((a, b) => a.open - b.open)) {
    let best = [...order, c];
    let bestCost = costOf(best);
    for (let i = 0; i < order.length; i++) {
      const o = [...order.slice(0, i), c, ...order.slice(i)];
      const k = costOf(o);
      if (k < bestCost) {
        bestCost = k;
        best = o;
      }
    }
    order = best;
  }
  let improved = true;
  let bestCost = costOf(order);
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < order.length; j++) {
        if (i === j) continue;
        const o = order.slice();
        const [x] = o.splice(i, 1);
        o.splice(j, 0, x);
        const k = costOf(o);
        if (k < bestCost - 1e-9) {
          bestCost = k;
          order = o;
          improved = true;
        }
      }
    }
  }
  return order;
}

/**
 * 推薦用餐地點：離上一站近、用餐時間有營業的餐廳或夜市市場。
 * variant 用來「換一家」。
 */
export function pickMeal(opts: {
  near: [number, number];
  start: number;
  minutes: number;
  pool: Place[];
  mode: TravelMode;
  used: Set<string>;
  variant?: number;
}): Place | undefined {
  const { near, start, minutes, pool, mode, used, variant = 0 } = opts;
  const rand = rng(variant + 7);
  const scored: { p: Place; s: number }[] = [];
  for (const p of pool) {
    if (used.has(p.id) || !isEatery(p)) continue;
    const [open, close] = windowFor(p);
    const w = !parseOpenHours(p.openHours) && /夜市/.test(p.name) ? [17 * 60, 24 * 60] : [open, close];
    if (start < w[0] - 15 || start + minutes > w[1]) continue;
    const km = haversineKm(near, [p.lat, p.lon]);
    if (km > 8) continue;
    // 越近越好；人氣店（Google 評分高、評論多）可以多走幾分鐘
    const pop = p.rating && p.ratingCount ? Math.max(0, (p.rating - 3.5) * Math.log10(p.ratingCount)) : 0;
    const s = estimateMinutes(near, [p.lat, p.lon], mode) - pop * 5 - (p.image ? 3 : 0) - (p.kind === "food" ? 4 : 0) - (variant ? rand() * 15 : 0);
    scored.push({ p, s });
  }
  scored.sort((a, b) => a.s - b.s);
  return scored[0]?.p;
}

export function scheduleSelected(opts: {
  selected: Place[];
  audiences: Audience[];
  duration: Duration;
  origin: [number, number];
  mode: TravelMode;
  /** 用餐時段要不要排入推薦美食 */
  withFood?: boolean;
  foodPool?: Place[];
  /** 「換一家」：每一餐各自的 variant，key 是餐別（午餐／晚餐） */
  mealVariant?: Record<string, number>;
  tips?: string[];
}): AutoPlan {
  const { selected, duration, origin, mode, withFood = false, foodPool = [], mealVariant = {} } = opts;
  const audiences: Audience[] = opts.audiences.length ? opts.audiences : ["friends"];
  const p = unionProfile(duration, audiences);
  const cands: Cand[] = [];
  for (const pl of selected) {
    const traits = traitsOf(pl);
    const w = visitWindow(pl, traits, Math.max(...audiences.map((a) => stayFor(pl, traits, a))));
    const [o, c] = windowFor(pl);
    const { open, close, stay } = w ?? { open: o, close: c, stay: 60 };
    cands.push({ place: pl, traits, fit: 0, group: groupOf(traits), stay, open, close, coord: [pl.lat, pl.lon], eatery: isEatery(pl), key: pl.id });
  }
  const order = bestOrder(cands, origin, mode, p);
  const sim = simulate(order, origin, mode, p);
  const stops: AutoStop[] = order.map((c, i) => ({
    place: c.place,
    reasons: [...new Set(audiences.flatMap((a) => reasonsFor(c.place, c.traits, a)))].slice(0, 4),
    ...sim.stops[i],
  }));
  let mealAfter: MealBlock | undefined = sim.mealAfter;
  if (withFood) {
    const used = new Set(selected.map((x) => x.id));
    stops.forEach((s, i) => {
      if (!s.mealBefore) return;
      const near: [number, number] = i === 0 ? origin : [stops[i - 1].place.lat, stops[i - 1].place.lon];
      const m = s.mealBefore;
      const place = pickMeal({ near, start: m.start, minutes: m.end - m.start, pool: foodPool, mode, used, variant: mealVariant[m.label] });
      if (place) {
        used.add(place.id);
        s.mealBefore = { ...m, place };
      }
    });
    if (mealAfter && stops.length) {
      const last = stops[stops.length - 1].place;
      const place = pickMeal({ near: [last.lat, last.lon], start: mealAfter.start, minutes: mealAfter.end - mealAfter.start, pool: foodPool, mode, used, variant: mealVariant[mealAfter.label] });
      if (place) mealAfter = { ...mealAfter, place };
    }
  }
  return {
    audiences,
    duration,
    start: p.start,
    end: p.end,
    stops,
    mealAfter,
    finish: sim.finish,
    totalTravel: sim.travel,
    tips: opts.tips ?? [],
  };
}
