import { NextResponse } from "next/server";

/**
 * 交通時間矩陣：有設定 ORS_API_KEY 時呼叫 OpenRouteService（免費金鑰），
 * 沒有金鑰或呼叫失敗時回傳 null，前端改用直線距離估算。
 */
const PROFILE = { driving: "driving-car", walking: "foot-walking", cycling: "cycling-regular" } as const;

export async function POST(req: Request) {
  const { points, mode } = (await req.json()) as { points: [number, number][]; mode: keyof typeof PROFILE };
  const key = process.env.ORS_API_KEY;
  if (!key || !Array.isArray(points) || points.length < 2 || points.length > 50 || !PROFILE[mode]) {
    return NextResponse.json({ matrix: null, source: "estimate" });
  }
  try {
    const res = await fetch(`https://api.openrouteservice.org/v2/matrix/${PROFILE[mode]}`, {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ locations: points.map(([lat, lon]) => [lon, lat]), metrics: ["duration"] }),
    });
    if (!res.ok) throw new Error(`ORS ${res.status}`);
    const data = (await res.json()) as { durations: (number | null)[][] };
    const matrix = data.durations.map((row) => row.map((s) => (s == null ? 9999 : Math.round(s / 60))));
    return NextResponse.json({ matrix, source: "openrouteservice" });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ matrix: null, source: "estimate" });
  }
}
