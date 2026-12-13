import { test } from "node:test";
import assert from "node:assert/strict";
import { fitScore, traitsOf } from "./audience.ts";
import { autoPlan, profileFor, toPlan } from "./autoplan.ts";
import type { Place } from "./types.ts";

let n = 0;
const mk = (name: string, lat: number, lon: number, extra: Partial<Place> = {}): Place => ({
  id: `p${n++}`,
  source: "sample",
  kind: "spot",
  name,
  description: "",
  county: "臺北市",
  address: "",
  lat,
  lon,
  categories: [],
  ...extra,
});

const origin: [number, number] = [25.04, 121.55];
const places = [
  mk("兒童探索館", 25.041, 121.551, { openHours: "09:00-17:00", description: "適合親子同遊，有溜滑梯與沙坑" }),
  mk("動物園", 25.045, 121.555, { openHours: "09:00-17:00" }),
  mk("親山古道", 25.05, 121.56, { description: "沿著石階一路爬升到山頂" }),
  mk("老街", 25.043, 121.553, { description: "悠閒散步、品嚐小吃" }),
  mk("觀光夜市", 25.046, 121.552, { description: "在地小吃" }),
  mk("河濱夜景", 25.047, 121.556, { description: "夕陽與夜景都很浪漫，適合情侶約會" }),
  mk("美術館", 25.042, 121.549, { openHours: "09:30-17:30", description: "館內設有電梯與無障礙設施" }),
  mk("遠方景點", 23.0, 120.2, { description: "親子 兒童 溜滑梯" }),
];

test("長者不排登山古道，親子也不排", () => {
  const t = traitsOf(places[2]);
  assert.ok(t.has("steep"));
  assert.equal(fitScore(places[2], t, "elder"), null);
  assert.equal(fitScore(places[2], t, "family"), null);
  for (let v = 0; v < 4; v++) {
    const plan = autoPlan({ places, audiences: ["elder"], duration: "full", origin, mode: "driving", variant: v });
    assert.ok(!plan.stops.some((s) => s.place.name === "親山古道"));
  }
});

test("親子優先排兒童與動物相關景點", () => {
  const plan = autoPlan({ places, audiences: ["family"], duration: "morning", origin, mode: "driving" });
  const names = plan.stops.map((s) => s.place.name);
  assert.ok(names.includes("兒童探索館") || names.includes("動物園"));
  assert.ok(plan.finish <= profileFor("morning", "family").end + 15);
});

test("半日行程不超過時段，也不排太遠的地點", () => {
  for (const audience of ["family", "elder", "couple", "friends"] as const) {
    for (const duration of ["morning", "afternoon", "evening"] as const) {
      const plan = autoPlan({ places, audiences: [audience], duration, origin, mode: "driving" });
      const p = profileFor(duration, audience);
      assert.ok(plan.stops.length <= p.maxStops);
      assert.ok(plan.stops.every((s) => s.late === 0), `${audience} ${duration} 超過開放時間`);
      assert.ok(!plan.stops.some((s) => s.place.name === "遠方景點"));
    }
  }
});

test("晚上的情侶行程：夜市、夜景排在傍晚之後，夜市可以當晚餐", () => {
  const plan = autoPlan({ places, audiences: ["couple"], duration: "evening", origin, mode: "driving" });
  const night = plan.stops.filter((s) => /夜市|夜景/.test(s.place.name));
  assert.ok(night.length > 0);
  assert.ok(night.every((s) => s.start >= 17 * 60));
  const market = plan.stops.find((s) => s.place.name === "觀光夜市");
  if (market) assert.equal(market.mealHere, "晚餐");
});

test("一日遊會安排午餐，套用後時間不變", () => {
  const plan = autoPlan({ places, audiences: ["friends"], duration: "full", origin, mode: "driving" });
  assert.ok(plan.stops.length >= 3);
  const lunch = plan.stops.some((s) => s.mealBefore?.label === "午餐" || s.mealHere === "午餐") || plan.mealAfter?.label === "午餐";
  assert.ok(lunch, "沒有午餐");
  const p = toPlan(plan);
  assert.deepEqual(p.order, plan.stops.map((s) => s.place.id));
  assert.equal(p.finish, plan.finish);
});

test("換一組會產生不同組合，換掉的地點不會再出現", () => {
  const a = autoPlan({ places, audiences: ["family"], duration: "full", origin, mode: "driving" });
  const ex = new Set([a.stops[0].place.id]);
  const b = autoPlan({ places, audiences: ["family"], duration: "full", origin, mode: "driving", exclude: ex });
  assert.ok(!b.stops.some((s) => ex.has(s.place.id)));
});

test("沒有資料時回傳空行程", () => {
  const plan = autoPlan({ places: [], audiences: ["couple"], duration: "full", origin, mode: "walking" });
  assert.equal(plan.stops.length, 0);
});

test("可以複選客群：親子＋長者同行取最保守的時段，也不排古道", () => {
  const p = profileFor("full", ["family", "elder"]);
  assert.equal(p.end, profileFor("full", "elder").end);
  assert.equal(p.hopLimit, 20);
  assert.equal(p.meals[0].minutes, 75);
  for (let v = 0; v < 3; v++) {
    const plan = autoPlan({ places, audiences: ["family", "elder"], duration: "full", origin, mode: "driving", variant: v });
    assert.deepEqual(plan.audiences, ["family", "elder"]);
    assert.ok(plan.stops.length > 0);
    assert.ok(!plan.stops.some((s) => s.place.name === "親山古道"));
    assert.ok(plan.finish <= p.end + 30);
  }
});

test("情侶＋朋友一起出遊的一日遊會排到晚上", () => {
  const p = profileFor("full", ["couple", "friends"]);
  assert.equal(p.start, 10 * 60);
  assert.equal(p.end, 20 * 60);
  assert.ok(p.meals.some((m) => m.label === "晚餐"));
});

test("費用選項：只排免費、避開要門票", () => {
  const paidPlaces = places.map((p, i) => ({ ...p, free: i % 2 === 0 ? true : undefined, paid: i % 2 === 1 ? true : undefined }));
  for (const audiences of [["family"], ["couple"], ["elder", "family"]] as const) {
    const free = autoPlan({ places: paidPlaces, audiences: [...audiences], duration: "full", origin, mode: "driving", fee: "free" });
    assert.ok(free.stops.every((s) => s.place.free));
    const notPaid = autoPlan({ places: paidPlaces, audiences: [...audiences], duration: "full", origin, mode: "driving", fee: "notPaid" });
    assert.ok(notPaid.stops.every((s) => !s.place.paid));
  }
});
