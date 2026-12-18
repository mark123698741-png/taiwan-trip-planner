"use client";

import { useMemo, useState } from "react";
import { AUDIENCES, type Audience } from "@/lib/audience";
import {
  DURATIONS,
  FEES,
  scheduleSelected,
  suggestByAudience,
  unionProfile,
  type AutoPlan,
  type Duration,
  type FeeFilter,
  type MealBlock,
} from "@/lib/autoplan";
import { haversineKm } from "@/lib/geo";
import { foodLinks, openExternal, townOf } from "@/lib/links";
import { fmt } from "@/lib/time";
import type { Place, TravelMode } from "@/lib/types";

const MODE_ICON: Record<TravelMode, string> = { driving: "🚗", cycling: "🛵", walking: "🚶" };
const audienceInfo = (a: Audience) => AUDIENCES.find((x) => x.value === a)!;

/**
 * 智慧排行程：
 * 1. 選時段、同行的人（可複選）、費用
 * 2. 每個客群各自推薦適合的地點，全部列出來讓使用者勾選
 * 3. 依勾選的地點排出時間，用餐時段可以排入附近的推薦美食
 */
export default function SmartPlanner(props: {
  places: Place[];
  origin: [number, number];
  originLabel: string;
  mode: TravelMode;
  county: string;
  onApply: (plan: AutoPlan) => void;
  onSelect: (p: Place) => void;
}) {
  const { places, origin, originLabel, mode, county, onApply, onSelect } = props;
  const [duration, setDuration] = useState<Duration>("full");
  const [audiences, setAudiences] = useState<Audience[]>(["family"]);
  const [fee, setFee] = useState<FeeFilter>("all");
  const [withFood, setWithFood] = useState(true);
  const [variant, setVariant] = useState(0);
  const [groups, setGroups] = useState<{ audience: Audience; places: Place[]; tips: string[] }[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [mealVariant, setMealVariant] = useState<Record<string, number>>({});

  const run = (v = 0, d = duration, a = audiences, f = fee) => {
    setVariant(v);
    setMealVariant({});
    if (!a.length) {
      setGroups(null);
      return;
    }
    const res = suggestByAudience({ places, audiences: a, duration: d, origin, mode, variant: v, fee: f });
    const g = res.map((r) => ({ audience: r.audience, places: r.plan.stops.map((s) => s.place), tips: r.plan.tips }));
    setGroups(g);
    // 預設全部勾選，使用者再取消不想去的
    setChecked(new Set(g.flatMap((x) => x.places.map((p) => p.id))));
  };

  const toggleAudience = (value: Audience) => {
    const next = audiences.includes(value) ? audiences.filter((x) => x !== value) : [...audiences, value];
    setAudiences(next);
    if (groups) run(0, duration, next);
  };

  const toggleCheck = (id: string) => {
    setChecked((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  /** 每個地點出現在哪些客群的推薦裡（用來標「也適合長者」） */
  const fitsOf = useMemo(() => {
    const m = new Map<string, Audience[]>();
    for (const g of groups ?? []) for (const p of g.places) m.set(p.id, [...(m.get(p.id) ?? []), g.audience]);
    return m;
  }, [groups]);

  const selectedPlaces = useMemo(() => {
    const seen = new Set<string>();
    const out: Place[] = [];
    for (const g of groups ?? [])
      for (const p of g.places)
        if (checked.has(p.id) && !seen.has(p.id)) {
          seen.add(p.id);
          out.push(p);
        }
    return out;
  }, [groups, checked]);

  const tips = useMemo(() => {
    const t = new Set((groups ?? []).flatMap((g) => g.tips));
    if (withFood) t.add("用餐地點優先挑附近的人氣店（Google 地圖評分高、評論多），其次是觀光署收錄的餐廳與夜市、市場；營業時間請先確認。");
    return [...t];
  }, [groups, withFood]);

  const result: AutoPlan | null = useMemo(() => {
    if (!groups || !selectedPlaces.length) return null;
    return scheduleSelected({ selected: selectedPlaces, audiences, duration, origin, mode, withFood, foodPool: places, mealVariant, tips });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlaces, withFood, mealVariant, mode, origin, duration, tips]);

  const span = unionProfile(duration, audiences);
  const over = result ? Math.max(0, result.finish - span.end) : 0;
  const total = groups ? new Set(groups.flatMap((g) => g.places.map((p) => p.id))).size : 0;

  const mealRow = (m: MealBlock, near?: Place) => (
    <div className="tl-meal">
      🍜 {fmt(m.start)}–{fmt(m.end)} {m.label}
      {m.place ? (
        <>
          ：<a onClick={() => onSelect(m.place!)}>{m.place.name}</a>
          {m.place.rating && ` ⭐${m.place.rating.toFixed(1)}`}
          {near && `（離上一站約 ${haversineKm([near.lat, near.lon], [m.place.lat, m.place.lon]).toFixed(1)} 公里）`}
          <button className="link swap" onClick={() => setMealVariant((v) => ({ ...v, [m.label]: (v[m.label] ?? 0) + 1 }))}>換一家</button>
        </>
      ) : (
        `（${near ? `${near.name}附近` : "出發地附近"}用餐）`
      )}
      <div>
        <button className="link swap" onClick={() => {
          const t = near ? townOf(near) : "";
          openExternal(foodLinks(near?.county ?? county, t)[0].url);
        }}>
          🏆 看{near ? townOf(near) || near.county : county}小吃排行（愛食記）
        </button>
      </div>
    </div>
  );

  return (
    <div className="smart">
      <h2>✨ 智慧排行程</h2>
      <p className="muted">選時段和同行的人，從{county}當天的景點、活動與美食中推薦，勾選想去的地點後自動排好時間。</p>

      <div className="seg">
        {DURATIONS.map((d) => (
          <button key={d.value} className={duration === d.value ? "on" : ""}
            onClick={() => { setDuration(d.value); if (groups) run(0, d.value); }}>
            {d.label}
          </button>
        ))}
      </div>

      <p className="aud-label">同行的人（可複選）</p>
      <div className="aud">
        {AUDIENCES.map((a) => (
          <button key={a.value} className={audiences.includes(a.value) ? "on" : ""} aria-pressed={audiences.includes(a.value)}
            onClick={() => toggleAudience(a.value)}>
            <span className="ico">{a.icon}</span>{a.label}{audiences.includes(a.value) && " ✓"}
          </button>
        ))}
      </div>
      <p className="muted">
        複選時會列出每一種同行者適合的地點，由你勾選最後要去哪些。
        {audiences.length === 0 && "請至少選一個。"}
      </p>

      <p className="aud-label">費用</p>
      <div className="seg fee">
        {FEES.map((f) => (
          <button key={f.value} className={fee === f.value ? "on" : ""}
            onClick={() => { setFee(f.value); if (groups) run(0, duration, audiences, f.value); }}>
            {f.label}
          </button>
        ))}
      </div>

      <label className="check-row">
        <input type="checkbox" checked={withFood} onChange={(e) => setWithFood(e.target.checked)} />
        🍜 用餐時間排入附近推薦美食
      </label>

      <button className="primary" onClick={() => run(0)} disabled={!places.length || !audiences.length}>
        {groups ? "重新推薦" : "幫我推薦行程"}
      </button>
      {!places.length && <p className="muted">資料載入中，或這一天在{county}沒有資料。</p>}

      {groups && total === 0 && <p className="muted">找不到適合的地點，可以換個時段、同行的人、費用條件或縣市試試。</p>}

      {groups && total > 0 && (
        <>
          <h3 className="sec">① 勾選想去的地點（已選 {selectedPlaces.length}／{total}）</h3>
          {groups.map((g) => {
            const info = audienceInfo(g.audience);
            return (
              <div key={g.audience} className="pick-group">
                <div className="pick-head">
                  {info.icon} {info.label}適合（{g.places.length}）
                </div>
                {g.places.length === 0 && <p className="muted">這個時段沒有找到適合{info.label}的地點。</p>}
                {g.places.map((p) => {
                  const also = (fitsOf.get(p.id) ?? []).filter((a) => a !== g.audience);
                  return (
                    <label key={p.id} className={`pick ${checked.has(p.id) ? "on" : ""}`}>
                      <input type="checkbox" checked={checked.has(p.id)} onChange={() => toggleCheck(p.id)} />
                      <span className="pick-body">
                        <a className="name" onClick={(e) => { e.preventDefault(); onSelect(p); }}>{p.name}</a>
                        <span className="row">
                          {p.kind === "food" && <span className="tag food">美食</span>}
                          {p.free && <span className="tag">免費</span>}
                          {p.paid && <span className="tag paid">需門票</span>}
                          {also.map((a) => <span key={a} className="tag also">也適合{audienceInfo(a).label}</span>)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            );
          })}
          <div className="row">
            <button onClick={() => setChecked(new Set(groups.flatMap((g) => g.places.map((p) => p.id))))}>全選</button>
            <button onClick={() => setChecked(new Set())}>全不選</button>
            <button onClick={() => run(variant + 1)}>🔄 換一批推薦</button>
          </div>

          <h3 className="sec">② 排好的行程</h3>
          {!result && <p className="muted">勾選至少一個地點，就會自動排出時間。</p>}
          {result && (
            <>
              <ol className="timeline">
                <li className="tl-start">
                  <span className="tl-time">{fmt(result.start)}</span>從{originLabel}出發
                </li>
                {result.stops.map((s, i) => (
                  <li key={s.place.id}>
                    {s.mealBefore && mealRow(s.mealBefore, i === 0 ? undefined : result.stops[i - 1].place)}
                    <div className="tl-travel">{MODE_ICON[mode]} 約 {s.travel} 分</div>
                    <div className={`tl-stop ${s.late ? "is-late" : ""}`}>
                      <span className="tl-time">{fmt(s.start)}–{fmt(s.end)}</span>
                      <a className="name" onClick={() => onSelect(s.place)}>{s.place.name}</a>
                      <div className="meta">
                        停留 {s.stay} 分{s.wait > 0 && `，等開放 ${s.wait} 分`}
                        {s.mealHere && `．${s.mealHere}就在這裡吃`}
                        {s.late > 0 && <span className="late">．超過開放時間 {s.late} 分</span>}
                      </div>
                      <div className="row">
                        {s.reasons.map((r) => <span key={r} className="tag">{r}</span>)}
                        <button className="link swap" onClick={() => toggleCheck(s.place.id)}>移除</button>
                      </div>
                    </div>
                  </li>
                ))}
                {result.mealAfter && <li>{mealRow(result.mealAfter, result.stops[result.stops.length - 1]?.place)}</li>}
              </ol>
              <div className="summary">
                <p>
                  共 {result.stops.length} 站，交通約 <b>{result.totalTravel} 分</b>，預計 <b>{fmt(result.finish)}</b> 結束。
                </p>
                {over > 0 && <p className="late">比建議的 {fmt(span.end)} 晚了 {over} 分，可以取消勾選幾站。</p>}
                <ul className="tips">
                  {tips.map((t) => <li key={t}>{t}</li>)}
                </ul>
                <p className="muted">交通時間以直線距離估算，套用後可在「我的行程」調整。</p>
              </div>
              <button className="apply full" onClick={() => onApply(result)}>✅ 套用到我的行程</button>
            </>
          )}
        </>
      )}
    </div>
  );
}
