"use client";

import { useState } from "react";
import { AUDIENCES, type Audience } from "@/lib/audience";
import { autoPlan, DURATIONS, type AutoPlan, type Duration } from "@/lib/autoplan";
import { fmt } from "@/lib/time";
import type { Place, TravelMode } from "@/lib/types";

const MODE_ICON: Record<TravelMode, string> = { driving: "🚗", cycling: "🛵", walking: "🚶" };

/** 智慧排行程：選時段與客群，自動從當天當地的景點與活動排出建議行程 */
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
  const [audience, setAudience] = useState<Audience>("family");
  const [variant, setVariant] = useState(0);
  const [exclude, setExclude] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<AutoPlan | null>(null);

  const run = (v: number, ex: Set<string>, d = duration, a = audience) => {
    setVariant(v);
    setExclude(ex);
    setResult(autoPlan({ places, audience: a, duration: d, origin, mode, variant: v, exclude: ex }));
  };

  const hint = AUDIENCES.find((x) => x.value === audience)?.hint;

  return (
    <div className="smart">
      <h2>✨ 智慧排行程</h2>
      <p className="muted">選時段和同行的人，自動從{county}當天的景點與活動排出建議行程。</p>

      <div className="seg">
        {DURATIONS.map((d) => (
          <button key={d.value} className={duration === d.value ? "on" : ""}
            onClick={() => { setDuration(d.value); if (result) run(0, new Set(), d.value); }}>
            {d.label}
          </button>
        ))}
      </div>

      <div className="aud">
        {AUDIENCES.map((a) => (
          <button key={a.value} className={audience === a.value ? "on" : ""}
            onClick={() => { setAudience(a.value); if (result) run(0, new Set(), duration, a.value); }}>
            <span className="ico">{a.icon}</span>{a.label}
          </button>
        ))}
      </div>
      {hint && <p className="muted">{hint}</p>}

      <button className="primary" onClick={() => run(0, new Set())} disabled={!places.length}>
        {result ? "重新排一次" : "幫我排行程"}
      </button>
      {!places.length && <p className="muted">資料載入中，或這一天在{county}沒有資料。</p>}

      {result && result.stops.length === 0 && (
        <p className="muted">找不到適合的地點，可以換個時段、客群或縣市試試。</p>
      )}

      {result && result.stops.length > 0 && (
        <>
          <ol className="timeline">
            <li className="tl-start">
              <span className="tl-time">{fmt(result.start)}</span>從{originLabel}出發
            </li>
            {result.stops.map((s, i) => (
              <li key={s.place.id}>
                {s.mealBefore && (
                  <div className="tl-meal">
                    🍱 {fmt(s.mealBefore.start)}–{fmt(s.mealBefore.end)} {s.mealBefore.label}
                    （{i === 0 ? "出發地" : result.stops[i - 1].place.name}附近）
                  </div>
                )}
                <div className="tl-travel">{MODE_ICON[mode]} 約 {s.travel} 分</div>
                <div className="tl-stop">
                  <span className="tl-time">{fmt(s.start)}–{fmt(s.end)}</span>
                  <a className="name" onClick={() => onSelect(s.place)}>{s.place.name}</a>
                  <div className="meta">
                    停留 {s.stay} 分{s.wait > 0 && `，等開放 ${s.wait} 分`}
                    {s.mealHere && `．${s.mealHere}就在這裡吃`}
                  </div>
                  <div className="row">
                    {s.reasons.map((r) => <span key={r} className="tag">{r}</span>)}
                    <button className="link swap" onClick={() => run(variant, new Set([...exclude, s.place.id]))}>換掉這站</button>
                  </div>
                </div>
              </li>
            ))}
            {result.mealAfter && (
              <li className="tl-meal">
                🍱 {fmt(result.mealAfter.start)}–{fmt(result.mealAfter.end)} {result.mealAfter.label}
              </li>
            )}
          </ol>
          <div className="summary">
            <p>
              共 {result.stops.length} 站，交通約 <b>{result.totalTravel} 分</b>，預計 <b>{fmt(result.finish)}</b> 結束。
            </p>
            <ul className="tips">
              {result.tips.map((t) => <li key={t}>{t}</li>)}
            </ul>
            <p className="muted">交通時間以直線距離估算，套用後可在「我的行程」調整。</p>
          </div>
          <div className="row">
            <button onClick={() => run(variant + 1, new Set())}>🔄 換一組</button>
            <button className="apply" onClick={() => onApply(result)}>✅ 套用到我的行程</button>
          </div>
        </>
      )}
    </div>
  );
}
