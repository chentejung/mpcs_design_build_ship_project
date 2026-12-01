import { Badge, Card, when } from "@/app/components/ui";
import type { SlotState } from "@/lib/platform/preparation";
import { acceptAttribute, formatText } from "@/lib/platform/uploads";
import { UploadForm } from "./PrepForms";

/** "used by run #1" / "used by runs #1 and #2". */
export function usedByText(runs: number[]): string {
  const refs = runs.map((n) => `#${n}`);
  if (refs.length <= 1) return `used by run ${refs[0] ?? ""}`.trim();
  return `used by runs ${refs.slice(0, -1).join(", ")} and ${refs[refs.length - 1]}`;
}

/** What the next upload into a slot does, in the auditor's words. */
export function nextUploadText(version: number, usedBy: number[]): string {
  return usedBy.length
    ? `A new upload becomes version ${version + 1}; version ${version} stays with the run that used it.`
    : `No run has used version ${version} yet, so a new upload replaces it.`;
}

/** One upload slot: what it takes, its current file and version, its checks and the upload form. */
export function SlotCard({ s, engagementId, canPrepare, uploadedBy, usedBy }: { s: SlotState; engagementId: string; canPrepare: boolean; uploadedBy?: string; usedBy: number[] }) {
  const t = s.template;
  const v = s.version;
  return (
    <Card
      title={t.label}
      actions={
        v ? (
          s.problems.length ? (
            <Badge tone="amber">
              <span aria-hidden="true">⚠</span> Version {v.version} · needs attention
            </Badge>
          ) : (
            <Badge tone="green">
              <span aria-hidden="true">✓</span> Version {v.version}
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
      {v && (
        <div className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span className="font-semibold">
            <span aria-hidden="true">✓ </span>Current: {v.files.map((f) => f.name).join(", ")}
          </span>
          <span className="block text-emerald-900">
            Version {v.version}
            {usedBy.length ? ` — ${usedByText(usedBy)}` : " — not used by a run yet"} · uploaded {when(v.uploaded_at)}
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
          {v && <p className="mt-1 text-xs text-slate-600">{nextUploadText(v.version, usedBy)}</p>}
        </div>
      )}
    </Card>
  );
}
