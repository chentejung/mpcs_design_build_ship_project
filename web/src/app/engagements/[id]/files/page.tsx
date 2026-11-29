import { Badge, Card, Notice } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { UploadForm } from "../PrepForms";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Files({ params }: PageProps<"/engagements/[id]/files">) {
  const { id } = await params;
  const { engagement, canPrepare } = await loadEngagement(id);
  const prep = await loadPreparation(id);

  return (
    <div className="space-y-4">
      <Card title="Opening balances">
        {prep.opening === "completed-engagement" && (
          <Notice kind="info">Pulled from last year&apos;s completed engagement (FY{engagement.reporting_year - 1}): its audited closing balances are this year&apos;s opening balances.</Notice>
        )}
        {prep.opening === "prior-year-files" && <Notice kind="info">Built from last year&apos;s audited trial balance and statements uploaded below (first year on the platform).</Notice>}
        {prep.opening === "pending" && (
          <Notice kind="warn">
            Opening balances pending: FY{engagement.reporting_year - 1} isn&apos;t completed on the platform. Upload last year&apos;s audited trial balance and statements below, or complete last year&apos;s engagement. The run is blocked until then.
          </Notice>
        )}
      </Card>
      {prep.slots.map((s) => (
        <Card
          key={s.template.id}
          title={s.template.label}
          actions={
            s.version ? (
              <Badge tone={s.problems.length ? "amber" : "green"}>
                Version {s.version.version}
                {s.problems.length ? " · needs attention" : ""}
              </Badge>
            ) : s.template.required ? (
              <Badge tone="red">Required</Badge>
            ) : (
              <Badge>Optional</Badge>
            )
          }
        >
          <p className="text-sm text-slate-600">
            {s.template.description}. Format: .{s.template.format}
            {s.template.multiple ? " (one file, or one per month)" : ""}.
          </p>
          {s.version && (
            <p className="mt-2 text-sm">
              Current: {s.version.files.map((f) => f.name).join(", ")} · uploaded {new Date(s.version.uploaded_at).toLocaleString("en-GB")}
            </p>
          )}
          {s.problems.length > 0 && (
            <ul className="mt-2 list-inside list-disc text-sm text-amber-900">
              {s.problems.map((p, i) => (
                <li key={i}>{p.message}</li>
              ))}
            </ul>
          )}
          {canPrepare && (
            <div className="mt-3">
              <UploadForm engagementId={id} slot={s.template.id} multiple={!!s.template.multiple} accept={s.template.format === "xlsx" ? ".xlsx" : ".docx"} />
              {s.version && <p className="mt-1 text-xs text-slate-500">A new upload becomes the next version; earlier versions are kept.</p>}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
