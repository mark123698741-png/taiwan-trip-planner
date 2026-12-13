import type { Place } from "./types.ts";

/**
 * Google 地圖搜尋網址（官方 Maps URLs，免金鑰、免費）。
 * 景點用名稱搜尋；活動通常沒有自己的評價，改搜尋舉辦場地。
 */
export function googleReviewsUrl(p: Place): string {
  const venue = p.address.split("．")[0];
  const query = p.kind !== "event" ? `${p.name} ${p.county}` : venue || p.name;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function reviewLabel(p: Place): string {
  return p.kind !== "event" ? "⭐ 看 Google 評價" : "⭐ 看場地 Google 評價";
}

/** 開外部連結：App 內交給系統（Google 地圖 App 或瀏覽器），網頁版開新分頁 */
export function openExternal(url: string) {
  if (typeof window !== "undefined" && "Capacitor" in window) window.location.href = url;
  else window.open(url, "_blank", "noopener");
}

/** 搜尋用的名稱：去掉「_」後的子名稱與括號，例如「大稻埕碼頭_貨櫃市集」→「大稻埕碼頭 貨櫃市集」 */
function searchName(p: Place): string {
  return p.name.replace(/[_＿]/g, " ").replace(/[（(][^）)]*[）)]/g, "").replace(/【[^】]*】/g, "").trim();
}

/** 網友推薦：Instagram 標籤、部落客文章（Google 搜尋）、YouTube 影片，全部是公開網址，免金鑰 */
export function socialLinks(p: Place): { label: string; url: string }[] {
  const name = searchName(p);
  const tag = name.replace(/[\s\p{P}\p{S}]/gu, "");
  const q = (s: string) => encodeURIComponent(s);
  return [
    { label: "📷 Instagram", url: `https://www.instagram.com/explore/tags/${q(tag)}/` },
    { label: "✍️ 部落客文章", url: `https://www.google.com/search?q=${q(`${name} ${p.county} 心得 推薦`)}` },
    { label: "▶️ YouTube", url: `https://www.youtube.com/results?search_query=${q(`${name} ${p.county}`)}` },
  ];
}
