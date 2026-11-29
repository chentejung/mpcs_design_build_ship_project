import { Card } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveAccountsAction } from "../prep-actions";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Accounts({ params }: PageProps<"/engagements/[id]/accounts">) {
  const { id } = await params;
  const { canPrepare } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (prep.accounts.status === "locked") return <Locked what="the column mapping" />;
  const names = Object.fromEntries(prep.accounts.rows.map((r) => [r.account, r.name]));

  return (
    <Card title="Account mapping">
      <p className="mb-3 text-sm text-slate-600">
        Every account on the current trial balance maps to the statement line it rolls up into; the revenue-cycle lines are examined in depth. Last year&apos;s confirmed mapping is applied automatically, so only new accounts need you.
      </p>
      <MappingTable
        key={prep.accounts.rows.map((r) => `${r.account}:${r.target}:${r.source}`).join("|")}
        engagementId={id}
        kind="accounts"
        editable={canPrepare}
        save={saveAccountsAction.bind(null, id, names)}
        rows={prep.accounts.rows.map((r) => ({ id: r.account, label: `${r.account} ${r.name}`, options: prep.accounts.targets, value: r.target, source: r.source }))}
      />
    </Card>
  );
}
