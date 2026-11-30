import type { SupabaseClient } from "@supabase/supabase-js";
import { getPreparation, mappingOf, type Preparation } from "./preparation";
import { confirmStep, saveAccountMap, saveColumnMaps, type ConfirmableStep } from "./workspace";

export type Engagement = { id: string; client_id: string; period_start: string; year_end: string };

const steps: Record<ConfirmableStep, { name: string; previous: (p: Preparation) => boolean; unresolved: string; next: string }> = {
  columns: { name: "Column mapping", previous: (p) => p.files.status === "done", unresolved: "A file is still missing a column the examination reads; map it first.", next: "account mapping" },
  accounts: { name: "Account mapping", previous: (p) => p.columns.status === "done", unresolved: "Every trial balance account needs a statement line first.", next: "classification" },
  classification: { name: "Classification", previous: (p) => p.accounts.status === "done", unresolved: "Every listed journal line needs a category (or Defer) first.", next: "the run" },
};

/**
 * Records the auditor's confirmation of a step against today's newest file versions, once the
 * earlier steps are done and nothing in this one needs a choice. The rule matches the auditor saw
 * are saved with it, so the run reads them and next year's engagement is offered them.
 */
export async function confirmPreparationStep(db: SupabaseClient, engagement: Engagement, step: ConfirmableStep): Promise<{ ok: string } | { error: string }> {
  const prep = await getPreparation(db, engagement);
  const s = steps[step];
  if (!s.previous(prep)) return { error: "Finish and confirm the earlier steps first." };
  if (!prep[step].resolved) return { error: s.unresolved };
  if (step === "columns") {
    for (const c of prep.columns.slots) {
      const map = Object.fromEntries(c.rows.filter((r) => r.source === "synonym" && r.field).map((r) => [r.header, r.field!]));
      await saveColumnMaps(db, engagement.client_id, { [c.slot]: map }, "rule");
    }
  }
  if (step === "accounts") {
    const rule = prep.accounts.rows.filter((r) => r.source === "rule" && r.target);
    await saveAccountMap(db, engagement.client_id, Object.fromEntries(rule.map((r) => [r.account, mappingOf(r.target!)])), "rule", Object.fromEntries(rule.map((r) => [r.account, r.name])));
  }
  await confirmStep(db, engagement.id, step, prep.basis);
  return { ok: `${s.name} confirmed. Next: ${s.next}.` };
}
