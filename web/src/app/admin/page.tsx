import { redirect } from "next/navigation";
import { Page } from "../components/AppHeader";
import { Card } from "../components/ui";
import { InviteForm, NewClientForm, OpenEngagementForm } from "./AdminForms";
import { createClient } from "@/lib/supabase/server";
import { currentAuditor } from "@/lib/platform/currentAuditor";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function FirmAdmin() {
  const supabase = await createClient();
  const me = supabase ? await currentAuditor(supabase) : null;
  if (!supabase || !me) redirect("/login");
  if (!me.isFirmAdmin) redirect("/");

  const [{ data: firm }, { data: clients }, { data: people }] = await Promise.all([
    supabase.from("firms").select("name").single(),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("profiles").select("id, full_name, employee_id, is_firm_admin").order("full_name"),
  ]);

  return (
    <Page>
      <h1 className="text-2xl font-semibold">Firm admin · {firm?.name}</h1>
      <div className="mt-6 space-y-6">
        <Card title="Invite an auditor">
          <p className="mb-3 text-sm text-slate-600">Accounts exist only by invitation. The invited auditor verifies their email and chooses a password.</p>
          <InviteForm />
        </Card>
        <Card title="Clients">
          <ul className="mb-4 list-inside list-disc text-sm">
            {(clients ?? []).map((c) => (
              <li key={c.id}>{c.name}</li>
            ))}
          </ul>
          <NewClientForm />
        </Card>
        <Card title="Open an engagement">
          <OpenEngagementForm clients={clients ?? []} people={(people ?? []).map((p) => ({ id: p.id, full_name: `${p.full_name} (${p.employee_id})` }))} />
        </Card>
        <Card title="People in the firm">
          <ul className="text-sm">
            {(people ?? []).map((p) => (
              <li key={p.id}>
                {p.full_name} · {p.employee_id}
                {p.is_firm_admin ? " · firm admin" : ""}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
