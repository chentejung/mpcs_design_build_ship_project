import { Page } from "@/app/components/AppHeader";
import { Badge } from "@/app/components/ui";
import { loadEngagement, loadPreparation, loadRuns } from "./context";
import { StepBar } from "./StepBar";
import { preparationSteps } from "@/lib/platform/progress";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function EngagementLayout({ children, params }: LayoutProps<"/engagements/[id]">) {
  const { id } = await params;
  const { engagement } = await loadEngagement(id);
  const [prep, runs] = await Promise.all([loadPreparation(id), loadRuns(id)]);
  const latestFiles = new Set(prep.slots.map((s) => s.version?.id).filter(Boolean));
  const stale = runs.length > 0 && runs[0].file_version_ids.some((v) => !latestFiles.has(v));
  return (
    <Page>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold">
          {engagement.client.name} · FY{engagement.reporting_year}
        </h1>
        {engagement.status === "completed" ? <Badge tone="green">Completed · read-only</Badge> : <Badge tone="blue">Open</Badge>}
        <span className="text-sm text-slate-600">Year ended {engagement.year_end}</span>
        {prep.opening === "pending" && <Badge tone="amber">Opening balances pending</Badge>}
      </div>
      <StepBar id={id} steps={preparationSteps(prep, runs.length, stale)} />
      <div className="mt-6">{children}</div>
    </Page>
  );
}
