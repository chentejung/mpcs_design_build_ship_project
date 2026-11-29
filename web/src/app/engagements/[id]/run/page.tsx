import Link from "next/link";
import { Card, Notice } from "@/app/components/ui";
import { loadEngagement, loadPreparation, loadRuns } from "../context";
import { RunButton } from "../PrepForms";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Run({ params }: PageProps<"/engagements/[id]/run">) {
  const { id } = await params;
  const { engagement, canPrepare } = await loadEngagement(id);
  const [prep, runs] = await Promise.all([loadPreparation(id), loadRuns(id)]);
  const checks: [string, boolean, string][] = [
    ["Opening balances", prep.opening !== "pending", "files"],
    ["Required files uploaded", prep.files.status === "done", "files"],
    ["Column mapping confirmed", prep.columns.status === "done", "columns"],
    ["Every trial balance account mapped", prep.accounts.status === "done", "accounts"],
    ["Every unplaced journal line classified or deferred", prep.classification.status === "done", "classification"],
  ];

  return (
    <Card title="Run the examination">
      <ul className="mb-4 space-y-1 text-sm">
        {checks.map(([label, ok, slug]) => (
          <li key={label}>
            {ok ? "✓" : "○"}{" "}
            {ok ? (
              label
            ) : (
              <Link className="text-blue-700 underline" href={`/engagements/${id}/${slug}`}>
                {label}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <p className="mb-4 text-sm text-slate-600">
        The run examines the revenue cycle in depth and every other line shallowly. Any difference, however small, stops it before the statements; if nothing differs, the same run compares all four of the client&apos;s statements. Each run is kept unchanged, with the files, mappings and thresholds it used
        {` (performance materiality ${engagement.performance_materiality}, clearly trivial ${engagement.clearly_trivial})`}.
      </p>
      {!canPrepare ? (
        <Notice kind="warn">Only the engagement&apos;s preparers can start a run while the engagement is open.</Notice>
      ) : prep.ready ? (
        <RunButton engagementId={id} />
      ) : (
        <Notice kind="warn">Finish the steps above to enable the run.</Notice>
      )}
      {runs.length > 0 && <p className="mt-4 text-sm text-slate-600">{runs.length} earlier run(s); see Run history.</p>}
    </Card>
  );
}
