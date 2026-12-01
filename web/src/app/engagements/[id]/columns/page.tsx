import { Badge, Card } from "@/app/components/ui";
import { loadEngagement, loadPreparation } from "../context";
import { Locked } from "../Locked";
import { MappingTable } from "../MappingTable";
import { saveColumnsAction } from "../prep-actions";
import { StepNav } from "../StepNav";
import { StepStatusNotice } from "../StepStatusNotice";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Columns({ params }: PageProps<"/engagements/[id]/columns">) {
  const { id } = await params;
  const { canPrepare, engagement } = await loadEngagement(id);
  const names = new Map(engagement.members.map((m) => [m.user_id, m.full_name]));
  const prep = await loadPreparation(id);
  if (prep.files.status !== "done")
    return (
      <>
        <Locked what="choosing the cycles and uploading every file they need" href={`/engagements/${id}/cycle-files`} label="Go to Cycle files" />
        <StepNav id={id} slug="columns" />
      </>
    );
  const step = prep.columns;

  return (
    <div className="space-y-4">
      <Card title="Column mapping" description="Each column of each uploaded spreadsheet is matched to the field the examination reads. Headers with the expected name match on their own; others are matched by rule or suggested by AI. Check them and confirm, even when nothing needs changing. Confirmed mappings are kept for this client and offered again next year.">
        <StepStatusNotice status={step.status} confirmation={step.confirmation} what="the column mapping" names={names} />
      </Card>
      {step.slots.some((c) => c.problems.length > 0) && (
        <Card title="Columns still missing">
          <ul className="space-y-2 text-sm">
            {step.slots
              .filter((c) => c.problems.length)
              .map((c) => (
                <li key={c.slot}>
                  <span className="font-medium">{c.label}</span>
                  <ul className="mt-1 list-inside list-disc text-amber-900">
                    {c.problems.map((p, i) => (
                      <li key={i}>{p.message}</li>
                    ))}
                  </ul>
                </li>
              ))}
          </ul>
        </Card>
      )}
      <Card
        title="Columns by file"
        actions={
          <div className="flex flex-wrap gap-1.5">
            {step.slots.map((c) => (
              <Badge key={c.slot} tone={c.done ? "green" : "amber"}>
                {c.done ? "✓" : "⚠"} {c.label}
              </Badge>
            ))}
          </div>
        }
      >
        <MappingTable
          key={step.slots.flatMap((c) => c.rows.map((r) => `${c.slot}:${r.header}:${r.field}:${r.source}`)).join("|")}
          engagementId={id}
          kind="columns"
          editable={canPrepare}
          requireAll={false}
          confirmed={step.status === "done"}
          confirmLabel="Confirm column mapping"
          save={saveColumnsAction.bind(null, id)}
          rows={step.slots.flatMap((c) =>
            c.rows.map((r) => ({ id: `${c.slot}::${r.header}`, group: c.label, label: r.header, detail: `${r.sheets.length > 1 ? "Sheets" : "Sheet"} ${r.sheets.map((n) => `"${n}"`).join(", ")} of the ${c.label.toLowerCase()}`, options: c.fields, value: r.field, source: r.source })),
          )}
        />
      </Card>
      <StepNav id={id} slug="columns" blocked={nextBlocked(step.status)} />
    </div>
  );
}

function nextBlocked(status: string) {
  if (status === "done") return undefined;
  if (status === "todo") return "Map the missing columns, then confirm.";
  return "Confirm the column mapping to continue.";
}
