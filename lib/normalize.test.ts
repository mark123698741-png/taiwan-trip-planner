import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupe, findRecords, fromCultureEvent, fromTourismEvent, fromTourismSpot } from "./normalize.ts";
import { suggestForGaps } from "./suggest.ts";
import { optimize } from "./optimizer.ts";
import { estimateMatrix } from "./geo.ts";
import { toStop } from "./windows.ts";
import type { Place } from "./types.ts";

test("在巢狀 JSON 中找到紀錄陣列", () => {
  const raw = { Events: { Event: [{ EventName: "A" }] } };
  assert.equal(findRecords(raw, "EventName").length, 1);
});

test("觀光署活動轉換：縣市與「台」→「臺」", () => {
  const p = fromTourismEvent({
    EventID: "E1", EventName: "燈會", Description: "<p>好看</p>", PositionLat: "22.99", PositionLon: "120.2",
    LocatedCities: "台南市", PostalAddress: { City: "臺南市", StreetAddress: "民族路" },
    StartDateTime: "2026-12-10T18:00:00+08:00", EndDateTime: "2027-01-10T22:00:00+08:00",
  });
  assert.equal(p?.county, "臺南市");
  assert.equal(p?.description, "好看");
  assert.equal(p?.kind, "event");
});

test("座標不在臺灣範圍的資料會被略過", () => {
  assert.equal(fromTourismSpot({ AttractionID: "X", AttractionName: "X", PositionLat: 0, PositionLon: 0 }), null);
});

test("文化部活動每個場次各自一筆", () => {
  const r = fromCultureEvent({
    UID: "u1", title: "音樂會", category: "1",
    showInfo: [
      { time: "2026/12/20 19:30:00", endTime: "2026/12/20 21:00:00", location: "臺北市中正區中山南路21-1號", locationName: "國家音樂廳", latitude: "25.0333", longitude: "121.5185", onSales: "Y" },
      { time: "2026/12/21 19:30:00", location: "高雄市", latitude: "", longitude: "" },
    ],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].county, "臺北市");
  assert.equal(r[0].start, "2026-12-20T19:30:00");
});

test("重複活動會被合併", () => {
  const a = fromTourismEvent({ EventID: "1", EventName: "市集", PositionLat: 25.04, PositionLon: 121.5, LocatedCities: "臺北市", StartDateTime: "2026-12-12T10:00" })!;
  const b = { ...a, id: "ce-x", source: "culture-event" as const };
  assert.equal(dedupe([a, b]).length, 1);
});

test("行程空檔會推薦順路景點", () => {
  const mk = (id: string, kind: "event" | "spot", lat: number, lon: number, extra: Partial<Place> = {}): Place => ({
    id, source: "sample", kind, name: id, description: "", county: "臺北市", address: "", lat, lon, categories: [], ...extra,
  });
  const morning = mk("早上活動", "event", 25.03, 121.52, { start: "2026-12-12T09:00", end: "2026-12-12T10:00" });
  const evening = mk("晚上活動", "event", 25.05, 121.52, { start: "2026-12-12T15:00", end: "2026-12-12T17:00" });
  const spot = mk("中間景點", "spot", 25.04, 121.52, { openHours: "08:00-18:00", visitMinutes: 60 });
  const far = mk("很遠的景點", "spot", 24.5, 121.0);
  const origin: [number, number] = [25.03, 121.52];
  const stops = [toStop(morning, 60), toStop(evening, 60)];
  const pts = [origin, ...stops.map((s) => [s.lat, s.lon] as [number, number])];
  const plan = optimize(stops, estimateMatrix(pts, "driving"), 9 * 60);
  const byId = new Map([morning, evening, spot, far].map((p) => [p.id, p]));
  const s = suggestForGaps({ plan, placesById: byId, origin, dayStart: 540, candidates: [spot, far], mode: "driving" });
  assert.deepEqual(s.map((x) => x.place.id), ["中間景點"]);
});

test("景點：結構化開放時段、免費旗標、數字分類代碼不顯示", () => {
  const p = fromTourismSpot({
    AttractionID: "A1", AttractionName: "公園", PositionLat: 25.03, PositionLon: 121.5, PostalAddress: { City: "臺北市" },
    ServiceTimeInfo: "每日開放", ServiceTimes: [{ StartTime: "08:00:00", EndTime: "17:30:00" }],
    IsAccessibleForFree: 1, AttractionClasses: ["1", "12"],
  })!;
  assert.equal(p.openHours, "08:00-17:30（每日開放）");
  assert.equal(p.free, true);
  assert.deepEqual(p.categories, []);
});

test("Google 評價連結：景點搜名稱，活動搜場地", async () => {
  const { googleReviewsUrl } = await import("./links.ts");
  const base = { source: "sample" as const, description: "", lat: 25, lon: 121.5, categories: [] };
  const spot = googleReviewsUrl({ ...base, id: "s", kind: "spot", name: "龍山寺", county: "臺北市", address: "臺北市萬華區廣州街211號" });
  assert.ok(decodeURIComponent(spot).endsWith("query=龍山寺 臺北市"));
  const ev = googleReviewsUrl({ ...base, id: "e", kind: "event", name: "音樂會", county: "臺北市", address: "國家音樂廳．臺北市中正區中山南路21-1號" });
  assert.ok(decodeURIComponent(ev).endsWith("query=國家音樂廳"));
});

test("免費判斷：門票說明寫免費入場才算，只有特定身分免費不算", async () => {
  const { detectFree } = await import("./normalize.ts");
  const yes = ["免費入場", "免費參觀，餐飲另計", "無", "免門票", "入園免門票", "參觀紀念館一律不收取費用", "票價 ：免費", "本館各樓層均為免費參觀。", "館內免費參觀，導覽清潔費30元"];
  const no = [
    "全票：80元；優待票：50元，免費身分：年滿65歲以上者",
    "入園費用:100元/人",
    "門票每人100元，可全額抵用消費",
    "開放場域為免費。展區需買門票。全票199元",
    "收費入園",
    "詳細參觀訊息請逕洽廠商網站說明",
  ];
  for (const t of yes) assert.equal(detectFree(undefined, t), true, t);
  for (const t of no) assert.equal(detectFree(undefined, t), undefined, t);
  assert.equal(detectFree(1, ""), true);
  assert.equal(detectFree(undefined, "", "園區開放民眾免費參觀，是散步的好去處"), true);
  assert.equal(detectFree(undefined, "", "6歲以下免費，全票150元"), undefined);
});

test("需付費判斷", async () => {
  const { detectPaid, detectFree } = await import("./normalize.ts");
  assert.equal(detectFree(undefined, "無入場費"), true);
  assert.equal(detectPaid("演出票價$500~$1500", undefined), true);
  assert.equal(detectPaid("全票：80元", undefined), true);
  assert.equal(detectPaid("", undefined), undefined);
  assert.equal(detectPaid("館內免費參觀，導覽清潔費30元", true), undefined);
});

test("網友推薦連結：Instagram 標籤去掉符號", async () => {
  const { socialLinks } = await import("./links.ts");
  const l = socialLinks({ id: "s", source: "sample", kind: "spot", name: "大稻埕碼頭_大稻埕碼頭貨櫃市集", description: "", county: "臺北市", address: "", lat: 25, lon: 121.5, categories: [] });
  assert.equal(decodeURIComponent(l[0].url), "https://www.instagram.com/explore/tags/大稻埕碼頭大稻埕碼頭貨櫃市集/");
  assert.ok(decodeURIComponent(l[1].url).includes("大稻埕碼頭 大稻埕碼頭貨櫃市集 臺北市 心得 推薦"));
  assert.ok(l[2].url.startsWith("https://www.youtube.com/results?search_query="));
});
