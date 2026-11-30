import { Badge, Card, Empty, fileSize, linkClass, Notice, SectionHeading, when } from "@/app/components/ui";
import { SLOT_TEMPLATES } from "@/lib/engine";
import { CYCLE_LIST, depthLabel } from "@/lib/platform/cycles";
import type { SlotState } from "@/lib/platform/preparation";
import { acceptAttribute, formatText } from "@/lib/platform/uploads";
import { slotVersions } from "@/lib/platform/workspace";
import { loadEngagement, loadPreparation } from "../context";
import { UploadForm } from "../PrepForms";
import { StepNav } from "../StepNav";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Files({ params }: PageProps<"/engagements/[id]/files">) {
  const { id } = await params;
  const { supabase, engagement, canPrepare } = await loadEngagement(id);
  const [prep, additional] = await Promise.all([loadPreparation(id), slotVersions(supabase, id, "additional")]);
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));

  const engagementSlots = prep.slots.filter((s) => !s.template.cycle);
  const cycles = CYCLE_LIST.map((c) => ({ cycle: c, slots: prep.slots.filter((s) => s.template.cycle === c.name) })).filter((c) => c.slots.length);
  const missing = prep.slots.filter((s) => s.required && !s.version);
  const reference = SLOT_TEMPLATES.additional;
  const referenceFiles = additional.flatMap((v) => v.files.map((f, i) => ({ ...f, index: i, version: v })));

  const slotCard = (s: SlotState) => <SlotCard key={s.template.id} s={s} engagementId={id} canPrepare={canPrepare} uploadedBy={s.version ? names.get(s.version.uploaded_by) : undefined} />;

  return (
    <div className="space-y-6">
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

      <Card tone="muted">
        {missing.length === 0 ? (
          <p className="text-sm text-emerald-900">
            <span aria-hidden="true">✓ </span>Every required file is uploaded. Additional resources are optional and never block the next step.
          </p>
        ) : (
          <p className="text-sm text-slate-800">
            <span className="font-medium">
              {missing.length} required file{missing.length === 1 ? "" : "s"} still to upload:
            </span>{" "}
            {missing.map((s) => s.template.label).join(", ")}. Every file the examination reads is required.
          </p>
        )}
      </Card>

      <section className="space-y-3">
        <SectionHeading title="Engagement files" description="Shared by every cycle: the trial balance, the full-year journal export and the client-prepared statements, plus last year's audited files while opening balances are pending." />
        {engagementSlots.map(slotCard)}
      </section>

      {cycles.map(({ cycle, slots }) => (
        <section key={cycle.slug} className="space-y-3">
          <SectionHeading title={cycle.name} description={`${depthLabel(cycle)}. The files below are read by this cycle's checks.`} />
          {slots.map(slotCard)}
        </section>
      ))}

      <section className="space-y-3">
        <SectionHeading title="Additional resources (optional)" description="Reference files for the team, such as board minutes, contracts or correspondence. A run never reads them, and they never block a step." />
        <Card>
          {referenceFiles.length === 0 ? (
            <Empty>No additional resources yet.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200">
              {referenceFiles.map((f) => (
                <li key={`${f.version.id}:${f.index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <a className={`${linkClass} font-medium`} href={`/api/files/${f.version.id}/${f.index}`}>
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

      <StepNav id={id} slug="files" blocked={missing.length ? "Upload every required file to continue." : prep.opening === "pending" ? "Opening balances are still pending." : undefined} />
    </div>
  );
}

function SlotCard({ s, engagementId, canPrepare, uploadedBy }: { s: SlotState; engagementId: string; canPrepare: boolean; uploadedBy?: string }) {
  const t = s.template;
  return (
    <Card
      title={t.label}
      actions={
        s.version ? (
          s.problems.length ? (
            <Badge tone="amber">
              <span aria-hidden="true">⚠</span> Version {s.version.version} · needs attention
            </Badge>
          ) : (
            <Badge tone="green">
              <span aria-hidden="true">✓</span> Version {s.version.version}
            </Badge>
          )
        ) : (
          <Badge tone="red">Required · missing</Badge>
        )
      }
    >
      <p className="text-sm text-slate-700">
        {t.description}. Format: {formatText(t)}
        {t.multiple ? " (one file, or one per month)" : ""}.{t.firstYearOnly ? " Required this year because there is no completed prior engagement." : ""}
      </p>
      {s.version && (
        <div className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span className="font-semibold">
            <span aria-hidden="true">✓ </span>Current: {s.version.files.map((f) => f.name).join(", ")}
          </span>
          <span className="block text-emerald-800">
            Version {s.version.version} · uploaded {when(s.version.uploaded_at)}
            {uploadedBy ? ` by ${uploadedBy}` : ""}
          </span>
        </div>
      )}
      {s.problems.length > 0 && (
        <ul className="mt-3 list-inside list-disc rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {s.problems.map((p, i) => (
            <li key={i}>{p.message}</li>
          ))}
        </ul>
      )}
      {canPrepare && (
        <div className="mt-3">
          <UploadForm engagementId={engagementId} slot={t.id} label={t.label} multiple={!!t.multiple} accept={acceptAttribute(t)} format={t.format} />
          {s.version && <p className="mt-1 text-xs text-slate-600">A new upload becomes the next version; earlier versions are kept.</p>}
        </div>
      )}
    </Card>
  );
}
