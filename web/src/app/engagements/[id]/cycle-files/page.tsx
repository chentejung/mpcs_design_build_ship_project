import Link from "next/link";
import { Badge, Card, linkClass, SectionHeading } from "@/app/components/ui";
import { CYCLE_LIST, depthLabel } from "@/lib/platform/cycles";
import { loadEngagement, loadPreparation, loadVersionUse } from "../context";
import { Locked } from "../Locked";
import { SlotCard } from "../SlotCard";
import { StepNav } from "../StepNav";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

/** The files the chosen cycles ask for, cycle by cycle. */
export default async function CycleFiles({ params }: PageProps<"/engagements/[id]/cycle-files">) {
  const { id } = await params;
  const { engagement, canPrepare } = await loadEngagement(id);
  const [prep, use] = await Promise.all([loadPreparation(id), loadVersionUse(id)]);
  if (prep.cycleFiles.status === "locked")
    return (
      <>
        <Locked what={prep.engagementFiles.status !== "done" ? "uploading the engagement files" : "choosing the cycles"} href={`/engagements/${id}/${prep.engagementFiles.status !== "done" ? "files" : "cycles"}`} label={prep.engagementFiles.status !== "done" ? "Go to Engagement files" : "Go to Cycles"} />
        <StepNav id={id} slug="cycle-files" />
      </>
    );
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  const chosen = new Set(prep.cycles.chosen ?? []);
  const cycles = CYCLE_LIST.filter((c) => chosen.has(c.name)).map((c) => ({ cycle: c, slots: prep.slots.filter((s) => s.template.cycle === c.name) }));
  const notChosen = CYCLE_LIST.filter((c) => !chosen.has(c.name));
  const missing = cycles.flatMap((c) => c.slots).filter((s) => s.required && !s.version);

  return (
    <div className="space-y-6">
      <Card
        title="Cycle files"
        description={
          <>
            The files the chosen cycles&apos; checks read, on top of the engagement files.{" "}
            <Link className={linkClass} href={`/engagements/${id}/cycles`}>
              Change the cycles
            </Link>
          </>
        }
      >
        {prep.cycleFiles.status === "skipped" ? (
          <p className="text-sm text-slate-800">None of the chosen cycles needs extra files in this template version; continue to the column mapping.</p>
        ) : missing.length === 0 ? (
          <p className="text-sm text-emerald-900">
            <span aria-hidden="true">✓ </span>Every file the chosen cycles need is uploaded.
          </p>
        ) : (
          <p className="text-sm text-slate-800">
            <span className="font-medium">
              {missing.length} file{missing.length === 1 ? "" : "s"} still to upload:
            </span>{" "}
            {missing.map((s) => s.template.label).join(", ")}.
          </p>
        )}
        {notChosen.length > 0 && <p className="mt-2 text-sm text-slate-700">Not chosen this year (trial balance check only): {notChosen.map((c) => c.name).join(", ")}.</p>}
      </Card>

      {cycles.map(({ cycle, slots }) => (
        <section key={cycle.slug} className="space-y-3">
          <SectionHeading title={cycle.name} actions={<Badge tone={cycle.deep ? "blue" : "slate"}>{depthLabel(cycle)}</Badge>} description={slots.length ? `${slots.length} file${slots.length === 1 ? "" : "s"} read by this cycle's checks.` : undefined} />
          {slots.length ? (
            slots.map((s) => (
              <SlotCard key={s.template.id} s={s} engagementId={id} canPrepare={canPrepare} uploadedBy={s.version ? names.get(s.version.uploaded_by) : undefined} usedBy={s.version ? (use.get(s.version.id) ?? []) : []} />
            ))
          ) : (
            <Card tone="muted">
              <p className="text-sm text-slate-800">No extra files in this template version: the {cycle.name.toLowerCase()} gets the trial balance and change analysis checks from the engagement files.</p>
            </Card>
          )}
        </section>
      ))}

      <StepNav id={id} slug="cycle-files" blocked={missing.length ? "Upload every file the chosen cycles need to continue." : undefined} />
    </div>
  );
}
