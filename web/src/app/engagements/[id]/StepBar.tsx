"use client";

import { usePathname } from "next/navigation";
import { STEP_STATE_TEXT as STATE_TEXT, type Step } from "@/lib/platform/progress";
import { isResultsView } from "./EngagementTabs";

const look: Record<Step["state"], { mark: (n: number) => string; tone: string }> = {
  done: { mark: () => "✓", tone: "border-emerald-300 bg-emerald-50 text-emerald-900" },
  review: { mark: () => "⚠", tone: "border-amber-400 bg-amber-50 text-amber-950" },
  todo: { mark: (n) => String(n), tone: "border-slate-400 bg-white text-slate-900" },
  redo: { mark: () => "↻", tone: "border-amber-400 bg-amber-50 text-amber-950" },
  locked: { mark: (n) => String(n), tone: "border-slate-200 bg-slate-50 text-slate-600" },
  skipped: { mark: () => "–", tone: "border-slate-300 bg-slate-100 text-slate-700" },
};

/**
 * The engagement's steps and where each stands. Status only: the auditor moves between steps with
 * the Previous and Next buttons at the bottom of each step, so no step is skipped.
 */
export function StepBar({ id, steps }: { id: string; steps: Step[] }) {
  const path = usePathname();
  const base = `/engagements/${id}`;
  // The steps belong to the Preparation tab; Results and Run history have their own.
  if (isResultsView(path, id)) return null;
  const isCurrent = (slug: string) => (slug ? path === `${base}/${slug}` || path.startsWith(`${base}/${slug}/`) : path === base);
  return (
    <nav aria-label="Engagement steps" className="mt-5">
      <ol className="flex flex-wrap gap-1.5 text-sm">
        {steps.map((s, i) => {
          const current = isCurrent(s.slug);
          const { mark, tone } = look[s.state];
          return (
            <li
              key={s.slug}
              aria-current={current ? "step" : undefined}
              title={STATE_TEXT[s.state]}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 ${tone} ${current ? "ring-2 ring-slate-900 ring-offset-1" : ""}`}
            >
              <span aria-hidden="true" className="w-3 text-center text-xs font-semibold">
                {mark(i + 1)}
              </span>
              <span className={current ? "font-semibold" : ""}>{s.label}</span>
              <span className="sr-only">: {STATE_TEXT[s.state]}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-slate-600">
        <span aria-hidden="true">✓</span> done · <span aria-hidden="true">⚠</span> needs your review and confirmation · <span aria-hidden="true">↻</span> redo: a file or an earlier step changed since it was confirmed · <span aria-hidden="true">–</span> not needed for the chosen cycles
      </p>
    </nav>
  );
}
