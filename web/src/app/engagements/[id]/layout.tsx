import { Page } from "@/app/components/AppHeader";
import { Badge, longDate } from "@/app/components/ui";
import { loadEngagement, loadPreparation, loadRuns, loadSteps } from "./context";
import { EngagementTabs } from "./EngagementTabs";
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
      </div>
      <EngagementTabs id={id} hasRun={runs.length > 0} />
      <StepBar id={id} steps={steps} />
      <div className="mt-6">{children}</div>
    </Page>
  );
}
