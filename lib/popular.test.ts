import { test } from "node:test";
import assert from "node:assert/strict";
import { fromGooglePlace, hoursFromWeekday, mergePopular, popularity, ratingLabel } from "./popular.ts";
import type { Place } from "./types.ts";

const g = (over: Record<string, unknown> = {}) => ({
  id: "abc",
  displayName: { text: "阿堂鹹粥" },
  formattedAddress: "700臺灣臺南市中西區西門路一段728號",
  location: { latitude: 22.99, longitude: 120.2 },
  rating: 4.4,
  userRatingCount: 8000,
  regularOpeningHours: { weekdayDescriptions: ["星期一: 05:00 – 12:30", "星期六: 05:00 – 12:30"] },
  googleMapsUri: "https://maps.google.com/?cid=1",
  primaryTypeDisplayName: { text: "早餐店" },
  businessStatus: "OPERATIONAL",
  ...over,
});

test("Google 人氣店轉成美食地點", () => {
  const p = fromGooglePlace(g(), "臺南市")!;
  assert.equal(p.kind, "food");
  assert.equal(p.county, "臺南市");
  assert.equal(p.address, "臺南市中西區西門路一段728號");
  assert.equal(p.openHours, "05:00-12:30");
  assert.equal(p.rating, 4.4);
  assert.equal(ratingLabel(p), "⭐ 4.4（8,000）");
});

test("評論太少、評分太低、歇業的店不收", () => {
  assert.equal(fromGooglePlace(g({ userRatingCount: 20 }), "臺南市"), null);
  assert.equal(fromGooglePlace(g({ rating: 3.6 }), "臺南市"), null);
  assert.equal(fromGooglePlace(g({ businessStatus: "CLOSED_PERMANENTLY" }), "臺南市"), null);
});

test("營業時間：午晚兩段取最早到最晚，跨夜也可以", () => {
  assert.equal(hoursFromWeekday(["星期六: 11:00 – 14:00, 17:00 – 21:00"]), "11:00-21:00");
  assert.equal(hoursFromWeekday(["星期六: 18:00 – 02:00"]), "18:00-02:00");
  assert.equal(hoursFromWeekday(["星期六: 休息"]), undefined);
});

test("同一家店把評分補到觀光署資料，不同的店另外加入", () => {
  const tourism: Place = { id: "tf-1", source: "tourism-food", kind: "food", name: "阿堂鹹粥", description: "老店", county: "臺南市", address: "", lat: 22.9901, lon: 120.2001, categories: [] };
  const other = fromGooglePlace(g({ id: "x2", displayName: { text: "文章牛肉湯" }, location: { latitude: 23.0, longitude: 120.21 } }), "臺南市")!;
  const merged = mergePopular([tourism], [fromGooglePlace(g(), "臺南市")!, other, other]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].rating, 4.4);
  assert.equal(merged[0].description, "老店");
  assert.ok(popularity(merged[0]) > 0);
});
