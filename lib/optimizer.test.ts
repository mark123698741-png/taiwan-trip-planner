import { test } from "node:test";
import assert from "node:assert/strict";
import { optimize, simulate } from "./optimizer.ts";
import { parseOpenHours } from "./time.ts";
import type { Stop } from "./types.ts";

// 一條直線上的 4 個點：0 是出發地，A=1、B=2、C=3，每格 10 分鐘
const line = (n: number) =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Math.abs(i - j) * 10));

const stop = (id: string, open = 0, close = 24 * 60, stay = 30): Stop => ({ id, lat: 0, lon: 0, stay, open, close });

test("沒有時間限制時，依距離由近到遠排", () => {
  const stops = [stop("C"), stop("A"), stop("B")];
  // stops[0]=C 在位置 3、stops[1]=A 在位置 1、stops[2]=B 在位置 2
  const pos = [0, 3, 1, 2];
  const m = pos.map((i) => pos.map((j) => Math.abs(i - j) * 10));
  const plan = optimize(stops, m, 9 * 60);
  assert.deepEqual(plan.order, ["A", "B", "C"]);
  assert.equal(plan.totalTravel, 30);
  assert.equal(plan.totalLate, 0);
});

test("時間窗會改變順序：晚上才開的點排最後", () => {
  const m = line(4);
  const stops = [stop("夜市", 17 * 60, 23 * 60), stop("B"), stop("C")];
  const plan = optimize(stops, m, 9 * 60);
  assert.equal(plan.order.at(-1), "夜市");
  assert.equal(plan.totalLate, 0);
});

test("simulate 會算出等待時間", () => {
  const m = line(2);
  const plan = simulate([0], [stop("A", 10 * 60)], m, 9 * 60);
  assert.equal(plan.schedule[0].arrive, 9 * 60 + 10);
  assert.equal(plan.schedule[0].wait, 50);
});

test("超過 8 個點改用啟發式，仍不遲到", () => {
  const n = 12;
  const m = line(n + 1);
  const stops = Array.from({ length: n }, (_, i) => stop(`P${i}`));
  const plan = optimize(stops.reverse(), m, 8 * 60);
  assert.equal(plan.order.length, n);
  assert.equal(plan.totalTravel, n * 10);
});

test("解析開放時間文字", () => {
  assert.deepEqual(parseOpenHours("每日 09:00-17:00"), [540, 1020]);
  assert.deepEqual(parseOpenHours("17：00～01：00"), [1020, 1500]);
  assert.equal(parseOpenHours("全天開放"), undefined);
});
