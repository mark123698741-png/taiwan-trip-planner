import type { Place } from "./types.ts";

/**
 * Google 地圖搜尋網址（官方 Maps URLs，免金鑰、免費）。
 * 景點用名稱搜尋；活動通常沒有自己的評價，改搜尋舉辦場地。
 */
export function googleReviewsUrl(p: Place): string {
  const venue = p.address.split("．")[0];
  const query = p.kind === "spot" ? `${p.name} ${p.county}` : venue || p.name;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function reviewLabel(p: Place): string {
  return p.kind === "spot" ? "⭐ 看 Google 評價" : "⭐ 看場地 Google 評價";
}

/** 開外部連結：App 內交給系統（Google 地圖 App 或瀏覽器），網頁版開新分頁 */
export function openExternal(url: string) {
  if (typeof window !== "undefined" && "Capacitor" in window) window.location.href = url;
  else window.open(url, "_blank", "noopener");
}
