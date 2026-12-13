"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { COUNTIES } from "@/lib/counties";
import { getMatrix } from "@/lib/matrix";
import { foodLinks, googleReviewsUrl, openExternal, reviewLabel, socialLinks, townOf } from "@/lib/links";
import { optimize } from "@/lib/optimizer";
import { popularity, ratingLabel } from "@/lib/popular";
import { toPlan, type AutoPlan } from "@/lib/autoplan";
import SmartPlanner from "./SmartPlanner";
import { nearbySpots, suggestForGaps, type GapSuggestion } from "@/lib/suggest";
import { fmt, parseHHMM } from "@/lib/time";
import type { Place, Plan, TravelMode } from "@/lib/types";
import { isOnDate, toStop, windowFor } from "@/lib/windows";

const MapView = dynamic(() => import("./MapView"), { ssr: false, loading: () => <div className="map">地圖載入中…</div> });

interface Dataset {
  updatedAt: string;
  sample: boolean;
  places: Place[];
}

interface TripItem {
  id: string;
  stay: number;
}

const STORAGE_KEY = "trip-v1";
const MODES: { value: TravelMode; label: string }[] = [
  { value: "driving", label: "開車" },
  { value: "cycling", label: "騎車" },
  { value: "walking", label: "步行" },
];

const todayLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function Planner() {
  const [data, setData] = useState<Dataset | null>(null);
  const [county, setCounty] = useState("臺北市");
  const [date, setDate] = useState(todayLocal);
  const [tab, setTab] = useState<"event" | "spot" | "food">("event");
  const [category, setCategory] = useState("");
  /** 費用篩選：all 全部、free 只看免費、notPaid 排除明確要付費的（含未標示費用） */
  const [fee, setFee] = useState<"all" | "free" | "notPaid">("all");
  const [query, setQuery] = useState("");
  const [trip, setTrip] = useState<TripItem[]>([]);
  const [startTime, setStartTime] = useState("09:00");
  const [mode, setMode] = useState<TravelMode>("driving");
  const [myLocation, setMyLocation] = useState<[number, number] | undefined>();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [matrixSource, setMatrixSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Place | null>(null);
  /** 手機版底部分頁；桌機版三欄同時顯示，不受影響 */
  const [pane, setPane] = useState<"list" | "map" | "trip" | "auto">("list");

  // 載入資料
  useEffect(() => {
    fetch("data/places.json")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ updatedAt: "", sample: true, places: [] }));
  }, []);

  // 讀取分享連結或上次的行程
  useEffect(() => {
    const hash = new URLSearchParams(location.hash.slice(1));
    const shared = hash.get("trip");
    try {
      const saved = shared ? JSON.parse(decodeURIComponent(shared)) : JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved?.trip) setTrip(saved.trip);
      if (saved?.county) setCounty(saved.county);
      if (saved?.date) setDate(saved.date);
      if (saved?.startTime) setStartTime(saved.startTime);
      if (saved?.mode) setMode(saved.mode);
    } catch {
      /* 格式錯誤就忽略 */
    }
  }, []);

  const snapshot = useMemo(() => ({ trip, county, date, startTime, mode }), [trip, county, date, startTime, mode]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }, [snapshot]);

  const byId = useMemo(() => new Map((data?.places ?? []).map((p) => [p.id, p])), [data]);
  const inCounty = useMemo(
    () => (data?.places ?? []).filter((p) => p.county === county && isOnDate(p, date)),
    [data, county, date],
  );
  const categories = useMemo(
    () => [...new Set(inCounty.filter((p) => p.kind === tab).flatMap((p) => p.categories))].sort(),
    [inCounty, tab],
  );
  const listed = inCounty.filter(
    (p) =>
      p.kind === tab &&
      (!category || p.categories.includes(category)) &&
      (fee === "all" || (fee === "free" ? p.free : !p.paid)) &&
      (!query || p.name.includes(query) || p.address.includes(query)),
  );
  // 美食依人氣排序（Google 評分 × 評論數），沒有評分的排後面
  if (tab === "food") listed.sort((a, b) => popularity(b) - popularity(a));

  const center = COUNTIES.find((c) => c.name === county)?.center ?? COUNTIES[0].center;
  const origin = myLocation ?? center;
  const tripPlaces = trip.map((t) => byId.get(t.id)).filter((p): p is Place => !!p);
  const routePlaces = plan ? plan.order.map((id) => byId.get(id)!).filter(Boolean) : tripPlaces;
  const inTrip = (id: string) => trip.some((t) => t.id === id);

  const add = (p: Place) => {
    if (inTrip(p.id)) return;
    setTrip((t) => [...t, { id: p.id, stay: p.visitMinutes ?? 60 }]);
    setPlan(null);
  };
  const remove = (id: string) => {
    setTrip((t) => t.filter((x) => x.id !== id));
    setPlan(null);
  };
  const move = (i: number, d: -1 | 1) => {
    setTrip((t) => {
      const j = i + d;
      if (j < 0 || j >= t.length) return t;
      const c = t.slice();
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
    setPlan(null);
  };

  async function runOptimize() {
    if (!tripPlaces.length) return;
    setBusy(true);
    const stops = trip.filter((t) => byId.has(t.id)).map((t) => toStop(byId.get(t.id)!, t.stay));
    const { matrix, source } = await getMatrix([origin, ...stops.map((s) => [s.lat, s.lon] as [number, number])], mode);
    setMatrixSource(source === "openrouteservice" ? "OpenRouteService 路線時間" : "直線距離估算");
    const result = optimize(stops, matrix, parseHHMM(startTime) ?? 540);
    setPlan(result);
    setTrip(result.order.map((id) => trip.find((t) => t.id === id)!));
    setBusy(false);
  }

  /** 套用智慧排行程：換掉目前的行程，直接帶入排好的時間 */
  const applyAuto = (a: AutoPlan) => {
    const p = toPlan(a);
    setTrip(p.stays);
    setStartTime(fmt(a.start));
    setPlan(p);
    setMatrixSource("直線距離估算（智慧排行程）");
    setPane("trip");
  };

  const smart = (
    <SmartPlanner
      places={inCounty}
      origin={origin}
      originLabel={myLocation ? "目前位置" : `${county}中心`}
      mode={mode}
      county={county}
      onApply={applyAuto}
      onSelect={(p) => { setSelected(p); setPane("map"); }}
    />
  );

  const suggestions: GapSuggestion[] = useMemo(() => {
    if (!plan || !data) return [];
    const preferred = tripPlaces.flatMap((p) => p.categories);
    return suggestForGaps({
      plan,
      placesById: byId,
      origin,
      dayStart: parseHHMM(startTime) ?? 540,
      candidates: inCounty,
      mode,
      preferredCategories: preferred,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, data, inCounty, mode, startTime]);

  /** 分享：用手機的分享選單送出文字版行程（LINE、訊息等） */
  const share = async () => {
    const lines = trip.map((t, i) => {
      const p = byId.get(t.id);
      const s = plan?.schedule.find((x) => x.id === t.id);
      return `${i + 1}. ${s ? `${fmt(s.start)}–${fmt(s.end)} ` : ""}${p?.name ?? ""}${p?.address ? `（${p.address}）` : ""}`;
    });
    const text = `我的行程 ${date}（${county}）\n${lines.join("\n")}`;
    if (navigator.share) await navigator.share({ title: "我的行程", text }).catch(() => undefined);
    else {
      await navigator.clipboard?.writeText(text).catch(() => undefined);
      alert("已複製行程文字");
    }
  };

  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        setMyLocation([pos.coords.latitude, pos.coords.longitude]);
        setPlan(null);
      },
      () => alert("無法取得目前位置"),
    );

  return (
    <div className="app">
      <header>
        <h1>全台活動行程規劃</h1>
        {data?.sample && <span className="badge warn">目前顯示範例資料</span>}
        {data && !data.sample && <span className="badge">資料更新：{new Date(data.updatedAt).toLocaleString("zh-TW")}</span>}
      </header>

      <section className="filters">
        <select value={county} onChange={(e) => { setCounty(e.target.value); setCategory(""); setPlan(null); }}>
          {COUNTIES.map((c) => <option key={c.name}>{c.name}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setPlan(null); }} />
        <input placeholder="搜尋名稱或地址" value={query} onChange={(e) => setQuery(e.target.value)} />
      </section>

      <main data-pane={pane}>
        <aside className="list">
          <div className="tabs">
            <button className={tab === "event" ? "on" : ""} onClick={() => { setTab("event"); setCategory(""); }}>
              活動（{inCounty.filter((p) => p.kind === "event").length}）
            </button>
            <button className={tab === "spot" ? "on" : ""} onClick={() => { setTab("spot"); setCategory(""); }}>
              景點（{inCounty.filter((p) => p.kind === "spot").length}）
            </button>
            <button className={tab === "food" ? "on" : ""} onClick={() => { setTab("food"); setCategory(""); }}>
              美食（{inCounty.filter((p) => p.kind === "food").length}）
            </button>
          </div>
          <div className="row">
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">全部分類</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select value={fee} onChange={(e) => setFee(e.target.value as typeof fee)}>
              <option value="all">費用：全部</option>
              <option value="free">確定免費</option>
              <option value="notPaid">免費＋未標示費用</option>
            </select>
          </div>
          {tab === "food" && (
            <div className="web-food">
              <div className="name">網友推薦的{county}小吃</div>
              <div className="row">
                {foodLinks(county).map((l) => (
                  <button key={l.label} onClick={() => openExternal(l.url)}>{l.label}</button>
                ))}
              </div>
            </div>
          )}
          {!data && <p className="muted">載入中…</p>}
          {data && listed.length === 0 && <p className="muted">這一天在{county}沒有符合條件的{tab === "event" ? "活動" : tab === "spot" ? "景點" : "美食（觀光署在部分縣市收錄的餐廳較少）"}。</p>}
          <ul>
            {listed.map((p) => (
              <li key={p.id} className={selected?.id === p.id ? "sel" : ""} onClick={() => { setSelected(p); setPane("map"); }}>
                <div className="name">{p.name}</div>
                <div className="meta">
                  {p.kind === "event" ? `${p.start?.slice(0, 10) ?? ""} ～ ${p.end?.slice(0, 10) ?? ""}` : p.openHours ?? (p.kind === "food" ? "營業時間請洽店家" : "開放時間請洽官網")}
                  {p.rating && <span className="tag star">{ratingLabel(p)}</span>}
                  {p.free && <span className="tag">免費</span>}
                  {p.paid && <span className="tag paid">需門票</span>}
                </div>
                <button className="link review" onClick={(e) => { e.stopPropagation(); openExternal(googleReviewsUrl(p)); }}>
                  {reviewLabel(p)}
                </button>
                <button disabled={inTrip(p.id)} onClick={(e) => { e.stopPropagation(); add(p); }}>
                  {inTrip(p.id) ? "已加入" : "＋ 加入行程"}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="center">
          <MapView center={center} places={[...listed, ...tripPlaces.filter((p) => !listed.includes(p))]} route={routePlaces} origin={origin} onSelect={setSelected} />
          {selected && (
            <div className="detail">
              <button className="close" onClick={() => setSelected(null)}>×</button>
              <h3>{selected.name}</h3>
              <p className="meta">{selected.address}</p>
              {selected.rating && <p className="meta">Google 地圖評分 {ratingLabel(selected)} 則評論</p>}
              {selected.kind === "event" && <p className="meta">{selected.start?.replace("T", " ")} ～ {selected.end?.replace("T", " ")}</p>}
              {selected.openHours && <p className="meta">{selected.kind === "food" ? "營業時間" : "開放時間"}：{selected.openHours}</p>}
              {selected.kind !== "food" && (
              <p className="meta">
                  門票：{selected.free ? "免費" : ""}
                  {selected.feeInfo && !(selected.free && /^免費/.test(selected.feeInfo)) ? `${selected.free ? "（" : ""}${selected.feeInfo}${selected.free ? "）" : ""}` : ""}
                  {!selected.free && !selected.feeInfo && "資料未提供，請洽官網"}
                </p>
              )}
              <p>{selected.description}</p>
              <div className="row">
                <button className="review-btn" onClick={() => openExternal(googleReviewsUrl(selected))}>{reviewLabel(selected)}</button>
                {selected.url && <button onClick={() => openExternal(selected.url!)}>官方網站</button>}
              </div>
              <h4>附近小吃推薦（{townOf(selected) || selected.county}）</h4>
              <div className="row">
                {foodLinks(selected.county, townOf(selected)).map((l) => (
                  <button key={l.label} onClick={() => openExternal(l.url)}>{l.label}</button>
                ))}
              </div>
              <h4>看網友推薦</h4>
              <div className="row">
                {socialLinks(selected).map((l) => (
                  <button key={l.label} onClick={() => openExternal(l.url)}>{l.label}</button>
                ))}
              </div>
              <button disabled={inTrip(selected.id)} onClick={() => add(selected)}>{inTrip(selected.id) ? "已加入" : "＋ 加入行程"}</button>
              {(() => {
                const near = nearbySpots(selected, inCounty);
                return near.length ? (
                  <>
                    <h4>附近景點（3 公里內）</h4>
                    <ul className="mini">
                      {near.map((n) => (
                        <li key={n.id}>
                          <a onClick={() => setSelected(n)}>{n.name}</a>
                          <button disabled={inTrip(n.id)} onClick={() => add(n)}>＋</button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null;
              })()}
              {(() => {
                const food = nearbySpots(selected, inCounty, 2, 5, "food");
                return food.length ? (
                  <>
                    <h4>附近美食（2 公里內）</h4>
                    <ul className="mini">
                      {food.map((n) => (
                        <li key={n.id}>
                          <a onClick={() => setSelected(n)}>{n.name}</a>
                          <button disabled={inTrip(n.id)} onClick={() => add(n)}>＋</button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null;
              })()}
            </div>
          )}
        </div>

        <aside className="auto">{smart}</aside>

        <aside className="trip">
          <details className="smart-inline">
            <summary>✨ 智慧排行程（選半日／一日、親子／長者／情侶）</summary>
            {smart}
          </details>
          <h2>我的行程</h2>
          <div className="row">
            <label>出發 <input type="time" value={startTime} onChange={(e) => { setStartTime(e.target.value); setPlan(null); }} /></label>
            <select value={mode} onChange={(e) => { setMode(e.target.value as TravelMode); setPlan(null); }}>
              {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div className="row">
            <span className="muted">起點：{myLocation ? "目前位置" : `${county}中心`}</span>
            <button className="link" onClick={locate}>使用我的位置</button>
          </div>
          {trip.length === 0 && (
            <p className="muted">
              從左邊清單加入活動或景點，或用
              <button className="link" onClick={() => setPane("auto")}>✨ 智慧排行程</button>
              自動排一份。
            </p>
          )}
          <ol>
            {trip.map((t, i) => {
              const p = byId.get(t.id);
              if (!p) return null;
              const s = plan?.schedule.find((x) => x.id === t.id);
              const [o, c] = windowFor(p);
              return (
                <li key={t.id}>
                  {s?.mealBefore && (
                    <div className="meal">🍱 {fmt(s.mealBefore.start)}–{fmt(s.mealBefore.end)} {s.mealBefore.label}</div>
                  )}
                  <div className="name">{p.name}</div>
                  {s ? (
                    <div className={`meta ${s.late ? "late" : ""}`}>
                      交通 {s.travelFromPrev} 分 → {fmt(s.start)}–{fmt(s.end)}
                      {s.wait > 0 && `（等 ${s.wait} 分）`}
                      {s.late > 0 && `（超過結束時間 ${s.late} 分）`}
                      {s.mealHere && `．${s.mealHere}在這裡吃`}
                    </div>
                  ) : (
                    <div className="meta">開放 {fmt(o)}–{fmt(c)}</div>
                  )}
                  <div className="row">
                    <label>停留 <input type="number" min={10} step={10} value={t.stay}
                      onChange={(e) => { const v = Number(e.target.value); setTrip((tr) => tr.map((x) => (x.id === t.id ? { ...x, stay: v } : x))); setPlan(null); }} /> 分</label>
                    <button onClick={() => move(i, -1)}>↑</button>
                    <button onClick={() => move(i, 1)}>↓</button>
                    <button onClick={() => remove(t.id)}>刪除</button>
                  </div>
                </li>
              );
            })}
          </ol>
          {plan?.mealAfter && <div className="meal">🍱 {fmt(plan.mealAfter.start)}–{fmt(plan.mealAfter.end)} {plan.mealAfter.label}</div>}
          <button className="primary" disabled={!trip.length || busy} onClick={runOptimize}>
            {busy ? "計算中…" : "⚡ 優化行程順序"}
          </button>
          {plan && (
            <div className="summary">
              <p>總交通時間 <b>{plan.totalTravel} 分</b>，預計 <b>{fmt(plan.finish)}</b> 結束。</p>
              {plan.totalLate > 0 && <p className="late">有行程超過結束時間，建議刪減停留時間或移除部分地點。</p>}
              <p className="muted">交通時間來源：{matrixSource}</p>
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="suggest">
              <h3>順路景點建議</h3>
              {suggestions.map((g) => (
                <div key={`${g.afterIndex}-${g.place.id}`} className="sug">
                  <div className="name">{g.place.name}</div>
                  <div className="meta">
                    空檔 {g.slack} 分，在「{g.afterIndex < 0 ? "出發" : byId.get(plan!.order[g.afterIndex])?.name}」之後順路，多花 {g.detour} 分（含停留 {g.stay} 分）
                  </div>
                  <button onClick={() => add(g.place)}>＋ 加入（再按一次優化）</button>
                </div>
              ))}
            </div>
          )}
          <div className="row">
            <button disabled={!trip.length} onClick={share}>分享行程</button>
            <button disabled={!trip.length} onClick={() => { setTrip([]); setPlan(null); }}>清空</button>
          </div>
        </aside>
      </main>
      <nav className="bottom-nav">
        <button className={pane === "list" ? "on" : ""} onClick={() => setPane("list")}>📋<span>找活動</span></button>
        <button className={pane === "map" ? "on" : ""} onClick={() => setPane("map")}>🗺️<span>地圖</span></button>
        <button className={pane === "auto" ? "on" : ""} onClick={() => setPane("auto")}>✨<span>智慧排程</span></button>
        <button className={pane === "trip" ? "on" : ""} onClick={() => setPane("trip")}>
          🧭<span>我的行程{trip.length ? `（${trip.length}）` : ""}</span>
        </button>
      </nav>
      <footer className="muted">
        資料來源：交通部觀光署觀光資訊資料庫、文化部藝文活動（政府資料開放授權條款第 1 版）．美食評分來自 Google 地圖．地圖 © OpenStreetMap 貢獻者
      </footer>
    </div>
  );
}
