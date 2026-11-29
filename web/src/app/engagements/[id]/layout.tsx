import { Page } from "@/app/components/AppHeader";
import { Badge } from "@/app/components/ui";
import { loadEngagement } from "./context";
import { StepBar } from "./StepBar";
import { preparationSteps } from "@/lib/platform/progress";

export default async function EngagementLayout({ children, params }: LayoutProps<"/engagements/[id]">) {
  const { id } = await params;
  const { supabase, engagement } = await loadEngagement(id);
  const steps = await preparationSteps(supabase, engagement);
  return (
    <Page>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold">
          {engagement.client.name} · FY{engagement.reporting_year}
        </h1>
        {engagement.status === "completed" ? <Badge tone="green">Completed · read-only</Badge> : <Badge tone="blue">Open</Badge>}
        <span className="text-sm text-slate-600">Year ended {engagement.year_end}</span>
      </div>
      <StepBar id={id} steps={steps} />
      <div className="mt-6">{children}</div>
    </Page>
  );
}
