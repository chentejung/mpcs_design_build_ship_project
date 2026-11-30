import Link from "next/link";
import { Card, Empty, linkClass, when } from "@/app/components/ui";
import { StepNav } from "../StepNav";
import { OutcomeBadge } from "../OutcomeBadge";
import { loadEngagement, loadRuns } from "../context";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function History({ params }: PageProps<"/engagements/[id]/history">) {
  const { id } = await params;
  const { engagement } = await loadEngagement(id);
  const runs = await loadRuns(id);
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  return (
    <>
      <Card title="Run history">
        {runs.length === 0 ? (
          <Empty>No runs yet.</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="py-1">Run</th>
                <th>Started</th>
                <th>By</th>
                <th>Outcome</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="py-2">#{r.number}</td>
                  <td>{when(r.started_at)}</td>
                  <td>{names.get(r.started_by) ?? "Former team member"}</td>
                  <td>
                    <OutcomeBadge outcome={r.outcome} />
                  </td>
                  <td className="space-x-3 text-right">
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
      <StepNav id={id} slug="history" />
    </>
  );
}
