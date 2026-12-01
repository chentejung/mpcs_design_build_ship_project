import { when } from "@/app/components/ui";
import type { StepStatus } from "@/lib/platform/preparation";
import type { StepConfirmation } from "@/lib/platform/workspace";

const tone: Record<StepStatus, string> = {
  done: "border-emerald-300 bg-emerald-50 text-emerald-900",
  review: "border-amber-300 bg-amber-50 text-amber-950",
  todo: "border-slate-300 bg-slate-50 text-slate-900",
  redo: "border-amber-300 bg-amber-50 text-amber-950",
  locked: "border-slate-200 bg-slate-50 text-slate-700",
  skipped: "border-slate-300 bg-slate-100 text-slate-800",
};

/** Where a confirmable step stands, and who confirmed it. */
export function StepStatusNotice({ status, confirmation, what, names }: { status: StepStatus; confirmation: StepConfirmation | null; what: string; names?: Map<string, string> }) {
  const by = confirmation ? `${names?.get(confirmation.confirmed_by) ?? "a team member"} on ${when(confirmation.confirmed_at)}` : "";
  const text: Record<StepStatus, React.ReactNode> = {
    done: (
      <>
        <span aria-hidden="true">✓ </span>Confirmed by {by}.
      </>
    ),
    review: (
      <>
        <span aria-hidden="true">⚠ </span>Needs your review: everything in {what} was resolved by rules or last year&apos;s mapping, but nobody has confirmed it for these files yet. Check it and confirm.
      </>
    ),
    todo: <>Some items below need a choice before {what} can be confirmed.</>,
    redo: (
      <>
        <span aria-hidden="true">↻ </span>Redo: confirmed by {by}, but a file or an earlier step changed since. Check {what} again and confirm.
      </>
    ),
    locked: <>Locked until the earlier steps are done.</>,
    skipped: <>Not needed for the chosen cycles.</>,
  };
  return <p className={`rounded-md border px-3 py-2 text-sm ${tone[status]}`}>{text[status]}</p>;
}
