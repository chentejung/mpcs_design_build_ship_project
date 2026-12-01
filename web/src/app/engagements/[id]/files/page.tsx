import { Card, Empty, fileSize, linkClass, Notice, SectionHeading, when } from "@/app/components/ui";
import { SLOT_TEMPLATES } from "@/lib/engine";
import { acceptAttribute, formatText } from "@/lib/platform/uploads";
import { slotVersions } from "@/lib/platform/workspace";
import { loadEngagement, loadPreparation, loadVersionUse } from "../context";
import { UploadForm } from "../PrepForms";
import { SlotCard } from "../SlotCard";
import { StepNav } from "../StepNav";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

/** The engagement files every cycle shares, the opening balances, and the optional additional resources. */
export default async function EngagementFiles({ params }: PageProps<"/engagements/[id]/files">) {
  const { id } = await params;
  const { supabase, engagement, canPrepare } = await loadEngagement(id);
  const [prep, additional, use] = await Promise.all([loadPreparation(id), slotVersions(supabase, id, "additional"), loadVersionUse(id)]);
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));

  const slots = prep.slots.filter((s) => !s.template.cycle);
  const missing = slots.filter((s) => s.required && !s.version);
  const reference = SLOT_TEMPLATES.additional;
  const referenceFiles = additional.flatMap((v) => v.files.map((f, i) => ({ ...f, index: i, version: v })));

  return (
    <div className="space-y-6">
      <Card title="Engagement files" description="The files every cycle shares: the trial balance, the full-year journal export and the client-prepared statements, plus last year's audited files while there is no completed prior engagement. You choose the cycles to examine, and upload their own files, in the next steps.">
        {missing.length === 0 ? (
          <p className="text-sm text-emerald-900">
            <span aria-hidden="true">✓ </span>Every engagement file is uploaded.
          </p>
        ) : (
          <p className="text-sm text-slate-800">
            <span className="font-medium">
              {missing.length} engagement file{missing.length === 1 ? "" : "s"} still to upload:
            </span>{" "}
            {missing.map((s) => s.template.label).join(", ")}.
          </p>
        )}
        <p className="mt-2 text-sm text-slate-700">Until a run uses a file, uploading again replaces it; once a run has used it, a new upload becomes the next version and the run keeps the one it used.</p>
      </Card>

      <Card title="Opening balances">
        {prep.opening === "completed-engagement" && (
          <Notice kind="info">Pulled from last year&apos;s completed engagement (FY{engagement.reporting_year - 1}): its audited closing balances are this year&apos;s opening balances.</Notice>
        )}
        {prep.opening === "prior-year-files" && <Notice kind="info">Built from last year&apos;s audited trial balance and statements uploaded below (first year on the platform).</Notice>}
        {prep.opening === "pending" && (
          <Notice kind="warn">
            Opening balances pending: FY{engagement.reporting_year - 1} isn&apos;t completed on the platform. Upload last year&apos;s audited trial balance and statements below (both required this year), or complete last year&apos;s engagement. The run is blocked until then.
          </Notice>
        )}
      </Card>

      <section className="space-y-3">
        <SectionHeading title="Files for every cycle" />
        {slots.map((s) => (
          <SlotCard key={s.template.id} s={s} engagementId={id} canPrepare={canPrepare} uploadedBy={s.version ? names.get(s.version.uploaded_by) : undefined} usedBy={s.version ? (use.get(s.version.id) ?? []) : []} />
        ))}
      </section>

      <section className="space-y-3">
        <SectionHeading title="Additional resources (optional)" description="Reference files for the team, such as board minutes, contracts or correspondence. A run never reads them, they never block a step, and every upload is kept." />
        <Card>
          {referenceFiles.length === 0 ? (
            <Empty>No additional resources yet.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200">
              {referenceFiles.map((f) => (
                <li key={`${f.version.id}:${f.index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <a className={linkClass} href={`/api/files/${f.version.id}/${f.index}`}>
                    {f.name}
                  </a>
                  <span className="text-slate-700">
                    {fileSize(f.size)} · uploaded {when(f.version.uploaded_at)} by {names.get(f.version.uploaded_by) ?? "a former team member"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canPrepare && (
            <div className="mt-4">
              <p className="mb-2 text-sm text-slate-700">Add one or more {formatText(reference)} files (at most 4 MB per upload).</p>
              <UploadForm engagementId={id} slot="additional" label={reference.label} multiple accept={acceptAttribute(reference)} format={reference.format} />
            </div>
          )}
        </Card>
      </section>

      <StepNav id={id} slug="files" blocked={missing.length ? "Upload every engagement file to continue." : prep.opening === "pending" ? "Opening balances are still pending." : undefined} />
    </div>
  );
}
