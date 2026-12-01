"use client";

import { useState } from "react";
import { sizeChange } from "./parts";

export type ChangeRow = { key: string; lineItem: string; priorYear: number; currentYear: number; change: number; changePercent: number | null; needsExplanation: boolean };

// One series (the lines needing an explanation), so one hue and no legend: the caption names it.
// Every bar carries a direct value label, and the list under the chart is its table view.
const ACCENT = "#257de0";
const AXIS = "#c2c2c2";

const fmt = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const pct = (p: number) => `${p > 0 ? "▲" : p < 0 ? "▼" : ""} ${Math.abs(p).toFixed(1)}%`;

/** A clean scale end: the smallest of 10, 25, 50, 100 above the largest movement (capped at 100%). */
const scaleOf = (ps: (number | null)[]) => {
  const top = Math.max(0, ...ps.map((p) => Math.abs(p ?? 0)));
  return [10, 25, 50, 100].find((s) => top <= s) ?? 100;
};

/**
 * The lines needing an explanation, each with how much it grew (right) or shrank (left) against
 * last year, on one zero baseline, largest movement first. Lines below the thresholds are left out:
 * a big percentage on a small balance would only compete with the lines that matter.
 */
export function ChangeChart({ rows }: { rows: ChangeRow[] }) {
  const [active, setActive] = useState<string | null>(null);
  const shown = rows
    .filter((r) => r.needsExplanation)
    .map((r) => ({ ...r, size: sizeChange(r.priorYear, r.currentYear) }))
    .sort((a, b) => Math.abs(b.size ?? Infinity) - Math.abs(a.size ?? Infinity));
  if (!shown.length) return null;
  const scale = scaleOf(shown.map((r) => r.size));
  // The zero baseline sits in the middle only when lines moved both ways; otherwise at the edge the
  // bars grow from. Each side keeps 20% of its width free for the value label at the bar's tip.
  const grew = shown.some((r) => (r.size ?? 1) > 0);
  const shrank = shown.some((r) => (r.size ?? 0) < 0);
  const zero = grew && shrank ? 50 : grew ? 0 : 100;
  const room = grew && shrank ? 40 : 80;
  const half = (p: number) => `${(Math.min(Math.abs(p), scale) / scale) * room}%`;
  const at = (side: "left" | "right", extra?: string) => (side === "left" ? `calc(${zero}%${extra ? ` + ${extra}` : ""})` : `calc(${100 - zero}%${extra ? ` + ${extra}` : ""})`);

  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-semibold text-slate-900">Change against last year: lines to explain</figcaption>
      <ul className="relative" aria-label="Change against last year of each line to explain">
        {shown.map((r) => {
          const p = r.size;
          const on = active === r.key;
          const label = `${r.lineItem}: ${p === null ? "new this year" : `${p >= 0 ? "grew" : "shrank"} ${Math.abs(p).toFixed(1)}%`}, last year ${fmt(r.priorYear)}, this year ${fmt(r.currentYear)}`;
          return (
            <li
              key={r.key}
              tabIndex={0}
              aria-label={label}
              onPointerEnter={() => setActive(r.key)}
              onPointerLeave={() => setActive((k) => (k === r.key ? null : k))}
              onFocus={() => setActive(r.key)}
              onBlur={() => setActive((k) => (k === r.key ? null : k))}
              className={`relative grid grid-cols-[minmax(7rem,13rem)_1fr] items-center gap-3 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-navy-600 ${on ? "bg-slate-50" : ""}`}
            >
              <span className="truncate py-1 text-sm font-medium text-slate-900" title={r.lineItem}>
                {r.lineItem}
              </span>
              <span className="relative h-7">
                <span aria-hidden="true" className="absolute inset-y-0 w-px" style={{ background: AXIS, left: `${zero}%` }} />
                {p === null ? (
                  <span className="absolute top-1/2 ml-2 -translate-y-1/2 text-xs text-slate-700" style={{ left: `${zero}%` }}>
                    new this year
                  </span>
                ) : (
                  <>
                    <span
                      aria-hidden="true"
                      className={`absolute top-1/2 h-3.5 -translate-y-1/2 ${p >= 0 ? "rounded-r" : "rounded-l"}`}
                      style={{ background: ACCENT, width: half(p), ...(p >= 0 ? { left: at("left") } : { right: at("right") }) }}
                    />
                    <span
                      className="absolute top-1/2 -translate-y-1/2 px-1 text-xs whitespace-nowrap tabular-nums text-slate-700"
                      style={p >= 0 ? { left: at("left", half(p)) } : { right: at("right", half(p)) }}
                    >
                      {Math.abs(p) > scale ? `${pct(p)} ›` : pct(p)}
                    </span>
                  </>
                )}
              </span>
              {on && (
                <span role="tooltip" className="pointer-events-none absolute top-full right-2 z-10 mt-0.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
                  <span className="block text-sm font-semibold tabular-nums text-slate-900">
                    {fmt(r.priorYear)} → {fmt(r.currentYear)}
                  </span>
                  <span className="block text-slate-700">
                    {r.lineItem} · change {fmt(r.change)}
                    {p === null ? "" : ` (${pct(p)})`}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className="grid grid-cols-[minmax(7rem,13rem)_1fr] gap-3 px-1 text-[11px] text-slate-500 tabular-nums">
        <span />
        <span className="relative h-4">
          {shrank && (
            <span className="absolute -translate-x-1/2" style={{ left: `${zero - room}%` }}>
              ▼ {scale}%
            </span>
          )}
          <span className="absolute -translate-x-1/2" style={{ left: `${zero}%` }}>
            0
          </span>
          {grew && (
            <span className="absolute -translate-x-1/2" style={{ left: `${zero + room}%` }}>
              ▲ {scale}%
            </span>
          )}
        </span>
      </div>
    </figure>
  );
}
