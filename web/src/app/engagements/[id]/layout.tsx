import Link from "next/link";
import { Page } from "@/app/components/AppHeader";
import { Badge, linkClass, longDate } from "@/app/components/ui";
import { loadEngagement, loadPreparation, loadRuns, loadSteps } from "./context";
import { StepBar } from "./StepBar";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function EngagementLayout({ children, params }: LayoutProps<"/engagements/[id]">) {
  const { id } = await params;
  const { engagement } = await loadEngagement(id);
  const [prep, runs, steps] = await Promise.all([loadPreparation(id), loadRuns(id), loadSteps(id)]);
  return (
    <Page>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-semibold">
            {engagement.client.name} · FY{engagement.reporting_year}
          </h1>
          {engagement.status === "completed" ? <Badge tone="green">Completed · read-only</Badge> : <Badge tone="blue">Open</Badge>}
          {engagement.is_group && <Badge tone="slate">Group</Badge>}
          <span className="text-sm text-slate-700">Year ended {longDate(engagement.year_end)}</span>
          {prep.opening === "pending" && <Badge tone="amber">Opening balances pending</Badge>}
        </div>
        {/* Views, not steps: always reachable, whatever the preparation's state. */}
        <nav aria-label="Engagement views" className="flex gap-4 text-sm">
          <Link className={linkClass} href={`/engagements/${id}`}>
            Setup
          </Link>
          {runs.length > 0 && (
            <>
              <Link className={linkClass} href={`/engagements/${id}/results`}>
                Latest results
              </Link>
              <Link className={linkClass} href={`/engagements/${id}/history`}>
                Run history
              </Link>
            </>
          )}
        </nav>
      </div>
      <StepBar id={id} steps={steps} />
      <div className="mt-6">{children}</div>
    </Page>
  );
}
