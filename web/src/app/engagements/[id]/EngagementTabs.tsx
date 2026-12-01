"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Results and Run history open here directly; Preparation holds every other step. */
const VIEWS = ["results", "history"] as const;

/** Whether a path is one of the result views rather than a preparation step. */
export function isResultsView(path: string, id: string) {
  return VIEWS.some((v) => path === `/engagements/${id}/${v}` || path.startsWith(`/engagements/${id}/${v}/`));
}

/**
 * The engagement's tabs: Preparation (the steps), Results and Run history. Results and Run history
 * open directly once there is a run, without going through the steps.
 */
export function EngagementTabs({ id, hasRun }: { id: string; hasRun: boolean }) {
  const path = usePathname();
  const base = `/engagements/${id}`;
  const active = path.startsWith(`${base}/results`) ? "results" : path.startsWith(`${base}/history`) ? "history" : "preparation";
  const tabs = [
    { key: "preparation", label: "Preparation", href: base, enabled: true },
    { key: "results", label: "Results", href: `${base}/results`, enabled: hasRun },
    { key: "history", label: "Run history", href: `${base}/history`, enabled: hasRun },
  ];
  return (
    <nav aria-label="Engagement views" className="mt-4 border-b border-slate-300">
      <ul className="-mb-px flex gap-1 text-sm">
        {tabs.map((t) => {
          const on = t.key === active;
          const look = on
            ? "border-slate-300 border-b-white bg-white font-semibold text-navy-950"
            : t.enabled
              ? "border-transparent text-navy-700 hover:border-slate-200 hover:bg-slate-50 hover:text-navy-950"
              : "border-transparent text-slate-400";
          return (
            <li key={t.key}>
              {t.enabled ? (
                <Link href={t.href} aria-current={on ? "page" : undefined} className={`block rounded-t-md border px-4 py-2 ${look}`}>
                  {t.label}
                </Link>
              ) : (
                <span aria-disabled="true" title="Available after the first run" className={`block cursor-not-allowed rounded-t-md border px-4 py-2 ${look}`}>
                  {t.label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
