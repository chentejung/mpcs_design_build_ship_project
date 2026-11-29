import { Badge, Card } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveColumnsAction } from "../prep-actions";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Columns({ params }: PageProps<"/engagements/[id]/columns">) {
  const { id } = await params;
  const { canPrepare } = await loadEngagement(id);
  const prep = await loadPreparation(id);
  if (prep.columns.status === "locked") return <Locked what="uploading the required files" />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Each column of each uploaded spreadsheet is matched to the field the examination reads. Headers with the expected name match on their own; others are matched by rule or suggested by AI, and you confirm them. Confirmed mappings are kept for this client and offered again next year.
      </p>
      {prep.columns.slots.map((c) => (
        <Card key={c.slot} title={c.label} actions={c.done ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">To confirm</Badge>}>
          {c.problems.length > 0 && (
            <ul className="mb-3 list-inside list-disc text-sm text-amber-900">
              {c.problems.map((p, i) => (
                <li key={i}>{p.message}</li>
              ))}
            </ul>
          )}
          <MappingTable
            key={c.rows.map((r) => `${r.header}:${r.field}:${r.source}`).join("|")}
            engagementId={id}
            kind="columns"
            editable={canPrepare}
            save={saveColumnsAction.bind(null, id, c.slot)}
            rows={c.rows.map((r) => ({ id: r.header, label: r.header, detail: `Sheet "${r.sheet}"`, options: c.fields, value: r.field, source: r.source }))}
          />
        </Card>
      ))}
    </div>
  );
}
