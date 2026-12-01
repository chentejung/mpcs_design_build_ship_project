import Link from "next/link";
import { Badge, Card, Empty, linkClass, tableClass, tbodyClass, tdClass, theadClass, thClass, when } from "@/app/components/ui";
import { SLOT_TEMPLATES, type SlotId } from "@/lib/engine";
import { allFileVersions } from "@/lib/platform/workspace";
import { StepNav } from "../StepNav";
import { OutcomeBadge } from "../OutcomeBadge";
import { loadEngagement, loadRuns, loadVersionUse } from "../context";
import { usedByText } from "../SlotCard";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function History({ params }: PageProps<"/engagements/[id]/history">) {
  const { id } = await params;
  const { supabase, engagement } = await loadEngagement(id);
  const [runs, versions, use] = await Promise.all([loadRuns(id), allFileVersions(supabase, id), loadVersionUse(id)]);
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  // File versions by slot, in the order the slots are listed; additional resources are reference files, listed on the Engagement files page.
  const slots = (Object.keys(SLOT_TEMPLATES) as SlotId[]).filter((s) => s !== "additional").map((s) => ({ slot: s, label: SLOT_TEMPLATES[s].label, versions: versions.filter((v) => v.slot === s).reverse() })).filter((s) => s.versions.length);

  return (
    <div className="space-y-6">
      <Card title="Run history">
        {runs.length === 0 ? (
          <Empty>No runs yet.</Empty>
        ) : (
          <table className={tableClass}>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Run</th>
                <th className={thClass}>Started</th>
                <th className={thClass}>By</th>
                <th className={thClass}>Outcome</th>
                <th className={thClass}>
                  <span className="sr-only">Links</span>
                </th>
              </tr>
            </thead>
            <tbody className={tbodyClass}>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className={`${tdClass} font-medium`}>#{r.number}</td>
                  <td className={tdClass}>{when(r.started_at)}</td>
                  <td className={tdClass}>{names.get(r.started_by) ?? "Former team member"}</td>
                  <td className={tdClass}>
                    <OutcomeBadge outcome={r.outcome} />
                  </td>
                  <td className={`${tdClass} space-x-3 text-right`}>
                    <Link className={linkClass} href={`/engagements/${id}/results?run=${r.number}`}>
                      Results
                    </Link>
                    <a className={linkClass} href={`/api/runs/${r.id}/workpapers`}>
                      Workpapers
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card
        title="File versions"
        description="Files are versioned between runs only: until a run uses a file, a new upload replaces it; once a run has used it, the next upload becomes a new version and the run keeps the one it used."
      >
        {slots.length === 0 ? (
          <Empty>No files uploaded yet.</Empty>
        ) : (
          <table className={tableClass}>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>File</th>
                <th className={thClass}>Version</th>
                <th className={thClass}>Uploaded</th>
                <th className={thClass}>Used by</th>
              </tr>
            </thead>
            <tbody className={tbodyClass}>
              {slots.flatMap((s) =>
                s.versions.map((v, i) => {
                  const used = use.get(v.id) ?? [];
                  return (
                    <tr key={v.id}>
                      <td className={tdClass}>{i === 0 ? <span className="font-medium text-slate-900">{s.label}</span> : <span className="sr-only">{s.label}</span>}</td>
                      <td className={tdClass}>
                        <span className="font-medium">Version {v.version}</span>
                        {i === 0 && (
                          <>
                            {" "}
                            <Badge tone="blue">Current</Badge>
                          </>
                        )}
                        <div className="text-xs text-slate-600">{v.files.map((f) => f.name).join(", ")}</div>
                      </td>
                      <td className={tdClass}>
                        {when(v.uploaded_at)}
                        <div className="text-xs text-slate-600">{names.get(v.uploaded_by) ?? "Former team member"}</div>
                      </td>
                      <td className={tdClass}>{used.length ? `Version ${v.version} — ${usedByText(used)}` : <span className="text-slate-700">Not used by a run yet: the next upload replaces it</span>}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        )}
      </Card>
      <StepNav id={id} slug="history" />
    </div>
  );
}
