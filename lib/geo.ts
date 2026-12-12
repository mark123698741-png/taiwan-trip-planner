import type { Matrix, TravelMode } from "./types.ts";

const R = 6371;

export function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 平均速度（公里／小時），已把道路繞行係數算進去 */
const SPEED: Record<TravelMode, number> = { driving: 30, cycling: 12, walking: 4.5 };
const DETOUR = 1.3;

export function estimateMinutes(a: [number, number], b: [number, number], mode: TravelMode): number {
  const km = haversineKm(a, b) * DETOUR;
  return Math.round((km / SPEED[mode]) * 60);
}

/** 沒有路線服務時的備援：用直線距離估算交通時間矩陣 */
export function estimateMatrix(points: [number, number][], mode: TravelMode): Matrix {
  return points.map((a) => points.map((b) => estimateMinutes(a, b, mode)));
}
