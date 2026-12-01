import Link from "next/link";
import { Card, Empty, linkClass, money } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveClassificationsAction } from "../prep-actions";
import { ConfirmStepButton } from "../PrepForms";
import { StepNav } from "../StepNav";
import { StepStatusNotice } from "../StepStatusNotice";

const label = (c: string) => (c === "deferred" ? "Defer (leave unclassified)" : c.replace(/-/g, " "));
const side = (n: number) => (n >= 0 ? `Dr ${money(n)}` : `Cr ${money(-n)}`);

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Classification({ params }: PageProps<"/engagements/[id]/classification">) {
  const { id } = await params;
  const { canPrepare, engagement } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (!prep.classification.needed)
    return (
      <div className="space-y-4">
        <Card tone="muted" title="Classification isn't needed">
          <p className="text-sm text-slate-800">
            Classification sorts the trade receivables journal lines for the revenue cycle&apos;s in-depth checks. The revenue cycle isn&apos;t one of the chosen cycles, so there is nothing to classify.{" "}
            <Link className={linkClass} href={`/engagements/${id}/cycles`}>
              Change the cycles
            </Link>
          </p>
        </Card>
        <StepNav id={id} slug="classification" />
      </div>
    );
  if (prep.accounts.status !== "done")
    return (
      <>
        <Locked what="the account mapping" href={`/engagements/${id}/accounts`} label="Go to Account mapping" />
        <StepNav id={id} slug="classification" />
      </>
    );
  const step = prep.classification;
  const people = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));

  return (
    <div className="space-y-4">
      <Card
        title="Classification"
        description={
          <>
            Journal lines on the trade receivables accounts are classified by the other side of their entry. These are the lines the rules can&apos;t place: confirm a category for each, or defer it. A deferred line stays &quot;Unclassified&quot; and the results say so.
          </>
        }
      >
        <StepStatusNotice status={step.status} confirmation={step.confirmation} what="the classification" names={people} />
        {step.problems.length > 0 && (
          <ul className="mt-3 list-inside list-disc text-sm text-amber-900">
            {step.problems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        {step.rows.length === 0 ? (
          <div className="space-y-3">
            <Empty>Every journal line was placed by the rules; there is nothing to classify by hand. Confirm to record that you checked.</Empty>
            {canPrepare && <ConfirmStepButton engagementId={id} step="classification" confirmed={step.status === "done"} disabled={!step.resolved} label="Confirm classification" />}
          </div>
        ) : (
          <MappingTable
            key={step.rows.map((r) => `${r.id}:${r.category}`).join("|")}
            engagementId={id}
            kind="classifications"
            editable={canPrepare}
            confirmed={step.status === "done"}
            confirmLabel="Confirm classification"
            optionLabels={Object.fromEntries([...new Set(step.rows.flatMap((r) => [...r.allowedCategories, "deferred"]))].map((c) => [c, label(c)]))}
            save={saveClassificationsAction.bind(null, id)}
            rows={step.rows.map((r) => ({
              id: r.id,
              label: `${r.entry} · ${r.date} · ${side(r.amount)} to ${r.account} ${r.accountName}`,
              detail: `"${r.description}" — other side: ${r.otherSide.map((o) => `${o.account} ${o.accountName} ${side(o.amount)}`).join("; ")}`,
              options: [...r.allowedCategories, "deferred"],
              // A saved choice wins; otherwise the rules' suggestion arrives pre-filled for the auditor to confirm or change.
              value: r.category ?? r.suggestion?.category ?? null,
              source: r.source === "ai" ? "ai" : r.category ? "confirmed" : r.suggestion ? "rule" : null,
              note: r.category ? undefined : r.suggestion?.reason,
            }))}
          />
        )}
      </Card>
      <StepNav id={id} slug="classification" blocked={step.status === "done" ? undefined : step.status === "todo" ? "Classify or defer every line, then confirm." : "Confirm the classification to continue."} />
    </div>
  );
}
