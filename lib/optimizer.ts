import type { Matrix, Plan, ScheduledStop, Stop } from "./types.ts";

/**
 * 有時間窗的單日行程排序（TSP with time windows）。
 * matrix 的第 0 列／欄是出發地，第 i+1 列對應 stops[i]。
 * 目標：先盡量不遲到，再讓結束時間最早（等於最省時間）。
 */

const LATE_PENALTY = 1000;

export function simulate(
  order: number[],
  stops: Stop[],
  matrix: Matrix,
  dayStart: number,
): Plan {
  let t = dayStart;
  let prev = 0;
  let totalTravel = 0;
  let totalLate = 0;
  const schedule: ScheduledStop[] = [];
  for (const i of order) {
    const s = stops[i];
    const travel = matrix[prev][i + 1];
    const arrive = t + travel;
    const start = Math.max(arrive, s.open);
    const end = start + s.stay;
    const late = Math.max(0, end - s.close);
    schedule.push({ id: s.id, arrive, start, end, wait: start - arrive, late, travelFromPrev: travel });
    totalTravel += travel;
    totalLate += late;
    t = end;
    prev = i + 1;
  }
  return { order: order.map((i) => stops[i].id), schedule, totalTravel, finish: t, totalLate };
}

function cost(p: Plan): number {
  return p.totalLate * LATE_PENALTY + p.finish + p.totalTravel * 0.01;
}

function permutations(n: number, visit: (perm: number[]) => void) {
  const a = Array.from({ length: n }, (_, i) => i);
  const c = new Array(n).fill(0);
  visit(a.slice());
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const k = i % 2 === 0 ? 0 : c[i];
      [a[k], a[i]] = [a[i], a[k]];
      visit(a.slice());
      c[i]++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
}

function nearestNeighbor(stops: Stop[], matrix: Matrix): number[] {
  const left = new Set(stops.map((_, i) => i));
  const order: number[] = [];
  let prev = 0;
  while (left.size) {
    let best = -1;
    let bestScore = Infinity;
    for (const i of left) {
      // 優先考慮快關門的點，再考慮距離
      const score = matrix[prev][i + 1] + stops[i].close * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    order.push(best);
    left.delete(best);
    prev = best + 1;
  }
  return order;
}

function localSearch(order: number[], evalOrder: (o: number[]) => number): number[] {
  let best = order.slice();
  let bestCost = evalOrder(best);
  let improved = true;
  while (improved) {
    improved = false;
    // 2-opt：反轉一段
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const cand = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
        const c = evalOrder(cand);
        if (c < bestCost - 1e-9) {
          best = cand;
          bestCost = c;
          improved = true;
        }
      }
    }
    // or-opt：把單一點搬到別的位置
    for (let i = 0; i < best.length; i++) {
      for (let j = 0; j < best.length; j++) {
        if (i === j) continue;
        const cand = best.slice();
        const [x] = cand.splice(i, 1);
        cand.splice(j, 0, x);
        const c = evalOrder(cand);
        if (c < bestCost - 1e-9) {
          best = cand;
          bestCost = c;
          improved = true;
        }
      }
    }
  }
  return best;
}

export function optimize(stops: Stop[], matrix: Matrix, dayStart: number): Plan {
  if (stops.length === 0) return { order: [], schedule: [], totalTravel: 0, finish: dayStart, totalLate: 0 };
  const evalOrder = (o: number[]) => cost(simulate(o, stops, matrix, dayStart));

  let bestOrder: number[];
  if (stops.length <= 8) {
    // 8 個點以內直接窮舉，保證最佳解（最多 40320 種）
    let bestCost = Infinity;
    bestOrder = [];
    permutations(stops.length, (p) => {
      const c = evalOrder(p);
      if (c < bestCost) {
        bestCost = c;
        bestOrder = p;
      }
    });
  } else {
    bestOrder = localSearch(nearestNeighbor(stops, matrix), evalOrder);
  }
  return simulate(bestOrder, stops, matrix, dayStart);
}
