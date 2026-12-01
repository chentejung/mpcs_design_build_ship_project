import { redirect } from "next/navigation";
import { Page } from "../components/AppHeader";
import { Badge, Card, PageTitle, tableClass, tbodyClass, tdClass, thClass, theadClass } from "../components/ui";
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
      <PageTitle title={`Firm admin · ${firm?.name ?? ""}`} description="Invite auditors, create clients and open each year's engagement." />
      <div className="mt-6 space-y-6">
        <Card title="Invite an auditor">
          <p className="mb-3 text-sm text-slate-700">Accounts exist only by invitation. The invited auditor verifies their email and chooses a password.</p>
          <InviteForm />
        </Card>
        <Card title="Clients">
          <ul className="mb-4 divide-y divide-slate-200 rounded-md border border-slate-200 text-sm">
            {(clients ?? []).map((c) => (
              <li key={c.id} className="px-3 py-2 font-medium text-navy-950">
                {c.name}
              </li>
            ))}
          </ul>
          <NewClientForm />
        </Card>
        <Card title="Open an engagement">
          <OpenEngagementForm clients={clients ?? []} people={(people ?? []).map((p) => ({ id: p.id, full_name: `${p.full_name} (${p.employee_id})` }))} />
        </Card>
        <Card title="People in the firm">
          <table className={tableClass}>
            <thead className={theadClass}>
              <tr>
                <th scope="col" className={thClass}>
                  Name
                </th>
                <th scope="col" className={thClass}>
                  Employee ID
                </th>
                <th scope="col" className={thClass}>
                  Role in the firm
                </th>
              </tr>
            </thead>
            <tbody className={tbodyClass}>
              {(people ?? []).map((p) => (
                <tr key={p.id}>
                  <td className={`${tdClass} font-medium text-navy-950`}>{p.full_name}</td>
                  <td className={tdClass}>{p.employee_id}</td>
                  <td className={tdClass}>{p.is_firm_admin ? <Badge tone="blue">Firm admin</Badge> : "Auditor"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </Page>
  );
}
