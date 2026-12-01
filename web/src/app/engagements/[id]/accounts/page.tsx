import { Card } from "@/app/components/ui";
import { targetGroups } from "@/lib/platform/preparation";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveAccountsAction } from "../prep-actions";
import { StepNav } from "../StepNav";
import { StepStatusNotice } from "../StepStatusNotice";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Accounts({ params }: PageProps<"/engagements/[id]/accounts">) {
  const { id } = await params;
  const { canPrepare, engagement } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (prep.columns.status !== "done")
    return (
      <>
        <Locked what="the column mapping" href={`/engagements/${id}/columns`} label="Go to Column mapping" />
        <StepNav id={id} slug="accounts" />
      </>
    );
  const step = prep.accounts;
  const names = Object.fromEntries(step.rows.map((r) => [r.account, r.name]));
  const people = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  const unmapped = step.rows.filter((r) => !r.target).length;
  const groups = targetGroups();

  return (
    <div className="space-y-4">
      <Card
        title="Account mapping"
        description="Every account on the current trial balance maps to the note line it is presented in, grouped under its face caption as the statements present it; the revenue-cycle lines are examined in depth. Last year's confirmed mapping is applied automatically, so usually only new accounts need you, but you still check and confirm the whole mapping."
      >
        <StepStatusNotice status={step.status} confirmation={step.confirmation} what="the account mapping" names={people} />
        <p className="mt-3 text-sm text-slate-700">
          {step.rows.length} account{step.rows.length === 1 ? "" : "s"} on the trial balance{unmapped ? ` · ${unmapped} still to map` : " · all mapped"}.
        </p>
      </Card>
      <Card>
        <MappingTable
          key={step.rows.map((r) => `${r.account}:${r.target}:${r.source}`).join("|")}
          engagementId={id}
          kind="accounts"
          editable={canPrepare}
          confirmed={step.status === "done"}
          confirmLabel="Confirm account mapping"
          save={saveAccountsAction.bind(null, id, names)}
          rows={step.rows.map((r) => ({ id: r.account, label: `${r.account} ${r.name}`, options: step.targets, value: r.target, source: r.source }))}
          optionGroups={groups.map((g) => ({ label: g.note, options: g.targets }))}
          composition={{ groups, names }}
        />
      </Card>
      <StepNav id={id} slug="accounts" blocked={step.status === "done" ? undefined : step.status === "todo" ? "Map every account, then confirm." : "Confirm the account mapping to continue."} />
    </div>
  );
}
