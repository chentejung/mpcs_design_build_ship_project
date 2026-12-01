import { Card, when } from "@/app/components/ui";
import { CYCLE_LIST, cycleFiles, depthLabel, lineItemsOf } from "@/lib/platform/cycles";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { CycleChooser } from "../PrepForms";
import { StepNav } from "../StepNav";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

/** The auditor ticks the cycles to examine this year; their files are asked for in the next step. */
export default async function Cycles({ params }: PageProps<"/engagements/[id]/cycles">) {
  const { id } = await params;
  const { canPrepare, engagement } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (prep.cycles.status === "locked")
    return (
      <>
        <Locked what="uploading the engagement files" href={`/engagements/${id}/files`} label="Go to Engagement files" />
        <StepNav id={id} slug="cycles" />
      </>
    );
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  const { choice, chosen } = prep.cycles;
  const options = CYCLE_LIST.map((c) => ({ name: c.name, deep: c.deep, depth: depthLabel(c), lineItems: lineItemsOf(c.name), files: cycleFiles(c.name).map((t) => t.label) }));

  return (
    <div className="space-y-4">
      <Card
        title="Cycles to examine"
        description="Tick the cycles to examine this year. Each chosen cycle's own files are asked for next, and its results are shown in depth. Every account is still mapped and every line still appears on the statements and in the initial analytical review; a cycle you don't choose gets the trial balance check only, and the results say it wasn't chosen."
      >
        {choice ? (
          <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <span aria-hidden="true">✓ </span>
            {chosen!.length === 1 ? "1 cycle" : `${chosen!.length} cycles`} chosen by {names.get(choice.confirmed_by) ?? "a team member"} on {when(choice.confirmed_at)}: {chosen!.join(", ")}.
          </p>
        ) : (
          <p className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900">No cycles chosen yet. Tick one or more and confirm.</p>
        )}
      </Card>
      <Card>
        <CycleChooser key={(chosen ?? []).join("|")} engagementId={id} cycles={options} chosen={chosen} editable={canPrepare} />
        {!canPrepare && <p className="mt-3 text-sm text-slate-700">Only the engagement&apos;s preparers can choose the cycles, and only while the engagement is open.</p>}
      </Card>
      <StepNav id={id} slug="cycles" blocked={chosen ? undefined : "Choose the cycles to examine to continue."} />
    </div>
  );
}
