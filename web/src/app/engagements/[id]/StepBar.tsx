"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type Step = { slug: string; label: string; state: "done" | "todo" | "locked" | "redo" };

/** The engagement's steps in order; a step unlocks when the ones before it are done. */
export function StepBar({ id, steps }: { id: string; steps: Step[] }) {
  const path = usePathname();
  return (
    <ol className="mt-4 flex flex-wrap gap-1 text-sm">
      {steps.map((s, i) => {
        const href = `/engagements/${id}${s.slug ? `/${s.slug}` : ""}`;
        const active = path === href;
        const mark = s.state === "done" ? "✓" : s.state === "redo" ? "↻" : String(i + 1);
        const tone =
          s.state === "locked"
            ? "text-slate-400 pointer-events-none"
            : active
              ? "bg-slate-900 text-white"
              : s.state === "redo"
                ? "bg-amber-50 text-amber-900 hover:bg-amber-100"
                : s.state === "done"
                  ? "bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  : "bg-slate-100 hover:bg-slate-200";
        return (
          <li key={s.slug}>
            <Link href={href} aria-disabled={s.state === "locked"} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 ${tone}`}>
              <span className="text-xs">{mark}</span>
              {s.label}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
