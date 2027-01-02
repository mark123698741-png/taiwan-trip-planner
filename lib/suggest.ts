import { estimateMinutes, haversineKm } from "./geo.ts";
import { parseOpenHours } from "./time.ts";
import type { Place, Plan, TravelMode } from "./types.ts";

export interface GapSuggestion {
  /** 插在第 afterIndex 站之後（-1 代表出發地之後） */
  afterIndex: number;
  slack: number;
  place: Place;
  detour: number;
  stay: number;
  score: number;
}

const DEFAULT_STAY = 60;
const MIN_SLACK = 30;

/**
 * 找行程空檔，推薦「繞路少、當下有開放、停留時間塞得進空檔」的景點。
 * 空檔 = 下一站開始時間 - 上一站結束時間 - 原本的交通時間。
 */
export function suggestForGaps(opts: {
  plan: Plan;
  placesById: Map<string, Place>;
  origin: [number, number];
  dayStart: number;
  candidates: Place[];
  mode: TravelMode;
  preferredCategories?: string[];
  perGap?: number;
}): GapSuggestion[] {
  const { plan, placesById, origin, dayStart, candidates, mode, preferredCategories = [], perGap = 3 } = opts;
  const chosen = new Set(plan.order);
  const out: GapSuggestion[] = [];

  for (let k = 0; k < plan.schedule.length; k++) {
    const next = plan.schedule[k];
    const prev = k === 0 ? undefined : plan.schedule[k - 1];
    const prevEnd = prev ? prev.end : dayStart;
    const slack = next.wait; // 到了要等開門的時間就是空檔
    if (slack < MIN_SLACK) continue;

    const a: [number, number] = prev ? coord(placesById.get(prev.id)!) : origin;
    const b = coord(placesById.get(next.id)!);
    const direct = next.travelFromPrev;
    const midKm = haversineKm(a, b) / 2;

    const gapList: GapSuggestion[] = [];
    for (const p of candidates) {
      if (chosen.has(p.id) || p.kind !== "spot") continue;
      const c = coord(p);
      // 粗篩：離兩點連線中點太遠的直接略過
      if (haversineKm(c, midpoint(a, b)) > midKm + 5) continue;
      const stay = p.visitMinutes ?? DEFAULT_STAY;
      const toP = estimateMinutes(a, c, mode);
      const fromP = estimateMinutes(c, b, mode);
      const detour = toP + stay + fromP - direct;
      if (detour > slack) continue;
      const hours = parseOpenHours(p.openHours);
      const visitStart = prevEnd + toP;
      if (hours && (visitStart < hours[0] || visitStart + stay > hours[1])) continue;
      const pref = p.categories.some((x) => preferredCategories.includes(x)) ? 1 : 0;
      const score = (toP + fromP - direct) * 1 - pref * 20 - (hours ? 5 : 0);
      gapList.push({ afterIndex: k - 1, slack, place: p, detour, stay, score });
    }
    gapList.sort((x, y) => x.score - y.score);
    out.push(...gapList.slice(0, perGap));
  }
  return out;
}

/** 某個地點附近的景點（給活動詳情頁「附近景點」用） */
export function nearbySpots(center: Place, candidates: Place[], radiusKm = 3, limit = 6, kind: Place["kind"] = "spot"): Place[] {
  const c = coord(center);
  return candidates
    .filter((p) => p.kind === kind && p.id !== center.id)
    .map((p) => ({ p, d: haversineKm(c, coord(p)) }))
    .filter((x) => x.d <= radiusKm)
    .sort((x, y) => x.d - y.d)
    .slice(0, limit)
    .map((x) => x.p);
}

function coord(p: Place): [number, number] {
  return [p.lat, p.lon];
}

function midpoint(a: [number, number], b: [number, number]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
