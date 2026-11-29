import { Card, money } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveClassificationsAction } from "../prep-actions";

const label = (c: string) => (c === "deferred" ? "Defer (leave unclassified)" : c.replace(/-/g, " "));
const side = (n: number) => (n >= 0 ? `Dr ${money(n)}` : `Cr ${money(-n)}`);

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Classification({ params }: PageProps<"/engagements/[id]/classification">) {
  const { id } = await params;
  const { canPrepare } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (prep.classification.status === "locked") return <Locked what="the account mapping" />;

  return (
    <Card title="Classification">
      <p className="mb-3 text-sm text-slate-600">
        Journal lines on the trade receivables accounts are classified by the other side of their entry. These are the lines the rules can&apos;t place: confirm a category for each, or defer it. A deferred line stays &quot;Unclassified&quot; and the results say so.
      </p>
      {prep.classification.problems.map((p, i) => (
        <p key={i} className="text-sm text-amber-900">
          {p.message}
        </p>
      ))}
      {prep.classification.rows.length === 0 ? (
        <p className="text-sm text-slate-600">Every journal line was placed by the rules; nothing to classify.</p>
      ) : (
        <MappingTable
          key={prep.classification.rows.map((r) => `${r.id}:${r.category}`).join("|")}
          engagementId={id}
          kind="classifications"
          editable={canPrepare}
          optionLabels={Object.fromEntries([...new Set(prep.classification.rows.flatMap((r) => [...r.allowedCategories, "deferred"]))].map((c) => [c, label(c)]))}
          save={saveClassificationsAction.bind(null, id)}
          rows={prep.classification.rows.map((r) => ({
            id: r.id,
            label: `${r.entry} · ${r.date} · ${side(r.amount)} to ${r.account} ${r.accountName}`,
            detail: `"${r.description}" — other side: ${r.otherSide.map((o) => `${o.account} ${o.accountName} ${side(o.amount)}`).join("; ")}`,
            options: [...r.allowedCategories, "deferred"],
            value: r.category,
            source: r.source === "ai" ? "ai" : r.category ? "confirmed" : null,
          }))}
        />
      )}
    </Card>
  );
}
