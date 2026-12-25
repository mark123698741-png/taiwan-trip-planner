import { test } from "node:test";
import assert from "node:assert/strict";
import { foodLinks, townOf } from "./links.ts";

test("從地址抓鄉鎮市區", () => {
  assert.equal(townOf({ address: "700臺南市中西區西門路一段728號", county: "臺南市" }), "中西區");
  assert.equal(townOf({ address: "306新竹縣關西鎮中山路142號", county: "新竹縣" }), "關西鎮");
  assert.equal(townOf({ address: "台北市中正區重慶南路", county: "臺北市" }), "中正區");
  assert.equal(townOf({ address: "", county: "臺北市" }), "");
});

test("小吃推薦連結：愛食記用「台」字縣市，帶鄉鎮關鍵字", () => {
  const [ifoodie, blog, ig] = foodLinks("臺南市", "中西區");
  assert.equal(decodeURIComponent(ifoodie.url), "https://ifoodie.tw/explore/台南市/list/中西區小吃");
  assert.ok(decodeURIComponent(blog.url).includes("臺南市中西區 小吃 推薦"));
  assert.ok(decodeURIComponent(ig.url).endsWith("/中西美食/"));
  assert.equal(decodeURIComponent(foodLinks("臺北市")[0].url), "https://ifoodie.tw/explore/台北市/list/小吃");
});
