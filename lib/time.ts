export const DEFAULT_OPEN = 9 * 60;
export const DEFAULT_CLOSE = 21 * 60;

export function fmt(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function parseHHMM(s: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return undefined;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 從開放時間文字中抓出第一個「HH:MM-HH:MM」區間，抓不到就回傳 undefined */
export function parseOpenHours(text?: string): [number, number] | undefined {
  if (!text) return undefined;
  const m = /(\d{1,2})[:：](\d{2})\s*[-~～至到]\s*(\d{1,2})[:：](\d{2})/.exec(text);
  if (!m) return undefined;
  const open = Number(m[1]) * 60 + Number(m[2]);
  let close = Number(m[3]) * 60 + Number(m[4]);
  if (close <= open) close += 24 * 60; // 跨夜，例如夜市 17:00-01:00
  return [open, close];
}
