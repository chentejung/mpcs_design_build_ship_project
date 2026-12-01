import Link from "next/link";
import { buttonClass, secondaryButtonClass } from "@/app/components/ui";
import { neighbours, type StepState } from "@/lib/platform/progress";
import { loadSteps } from "./context";

const WHY: Record<StepState, string> = {
  done: "",
  review: "Confirm this step to continue.",
  todo: "Finish this step to continue.",
  redo: "Check this step again and confirm it to continue.",
  locked: "Finish the earlier steps first.",
  skipped: "",
};

const href = (id: string, slug: string) => `/engagements/${id}${slug ? `/${slug}` : ""}`;

/**
 * Previous and Next at the bottom of a step. Next is enabled only once this step is done (after a
 * run, it leads to the results).
 */
export async function StepNav({ id, slug, blocked }: { id: string; slug: string; /** Why Next is disabled, in the step's own words. */ blocked?: string }) {
  const steps = await loadSteps(id);
  const { previous, next, canAdvance } = neighbours(steps, slug);
  const current = steps.find((s) => s.slug === slug);
  const reason = blocked ?? (current ? WHY[current.state] : "");
  return (
    <nav aria-label="Step navigation" className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
      <div>
        {previous && (
          <Link className={secondaryButtonClass} href={href(id, previous.slug)}>
            <span aria-hidden="true">←</span> Previous: {previous.label}
          </Link>
        )}
      </div>
      {next && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!canAdvance && reason && (
            <span id={`next-${slug || "setup"}-why`} className="text-sm text-slate-700">
              {reason}
            </span>
          )}
          {canAdvance ? (
            <Link className={buttonClass} href={href(id, next.slug)}>
              Next: {next.label} <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <span role="link" aria-disabled="true" aria-describedby={`next-${slug || "setup"}-why`} className={buttonClass}>
              Next: {next.label} <span aria-hidden="true">→</span>
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
