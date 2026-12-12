import { estimateMatrix } from "./geo.ts";
import type { Matrix, TravelMode } from "./types.ts";

/**
 * 交通時間矩陣。App 是純前端（沒有伺服器），所以直接從手機呼叫 OpenRouteService。
 * 建置時有設定 NEXT_PUBLIC_ORS_API_KEY（免費金鑰）才會用實際路線時間，否則用直線距離估算。
 */
const PROFILE = { driving: "driving-car", walking: "foot-walking", cycling: "cycling-regular" } as const;

export async function getMatrix(
  points: [number, number][],
  mode: TravelMode,
): Promise<{ matrix: Matrix; source: "openrouteservice" | "estimate" }> {
  const key = process.env.NEXT_PUBLIC_ORS_API_KEY;
  if (key && points.length >= 2 && points.length <= 50) {
    try {
      const res = await fetch(`https://api.openrouteservice.org/v2/matrix/${PROFILE[mode]}`, {
        method: "POST",
        headers: { Authorization: key, "Content-Type": "application/json" },
        body: JSON.stringify({ locations: points.map(([lat, lon]) => [lon, lat]), metrics: ["duration"] }),
      });
      if (!res.ok) throw new Error(`ORS ${res.status}`);
      const data = (await res.json()) as { durations: (number | null)[][] };
      return {
        matrix: data.durations.map((row) => row.map((s) => (s == null ? 9999 : Math.round(s / 60)))),
        source: "openrouteservice",
      };
    } catch {
      /* 沒網路或額度用完時改用估算 */
    }
  }
  return { matrix: estimateMatrix(points, mode), source: "estimate" };
}
