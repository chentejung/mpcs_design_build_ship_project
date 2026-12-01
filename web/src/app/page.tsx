import Link from "next/link";
import { redirect } from "next/navigation";
import { Page } from "./components/AppHeader";
import { Badge, Card, longDate, PageTitle, tableClass, tbodyClass, tdClass, thClass, theadClass } from "./components/ui";
import { createClient } from "@/lib/supabase/server";
import { byClient, listEngagements } from "@/lib/platform/engagements";

const roleLabel = { manager: "Engagement manager", preparer: "Preparer", reviewer: "Reviewer" } as const;

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function MyEngagements() {
  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const groups = byClient(await listEngagements(supabase, auth.user.id));
  const count = groups.reduce((n, g) => n + g.engagements.length, 0);

  return (
    <Page>
      <PageTitle
        title="My Engagements"
        description={
          count
            ? `${count} engagement${count === 1 ? "" : "s"} across ${groups.length} client${groups.length === 1 ? "" : "s"}. Only engagements whose team you are on are shown.`
            : "Only engagements whose team you are on are shown."
        }
      />
      <div className="mt-6">
        {groups.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-700">You aren&apos;t on any engagement team yet. Your firm admin or an engagement manager adds you.</p>
          </Card>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,31,53,0.06),0_1px_3px_rgba(15,31,53,0.04)]">
            <table className={tableClass}>
              <caption className="sr-only">My Engagements, grouped by client</caption>
              <colgroup>
                <col className="w-[30%]" />
                <col className="w-[12%]" />
                <col className="w-[22%]" />
                <col className="w-[20%]" />
                <col className="w-[16%]" />
              </colgroup>
              <thead className={theadClass}>
                <tr>
                  <th scope="col" className={`${thClass} pl-5`}>
                    Client
                  </th>
                  <th scope="col" className={thClass}>
                    Year
                  </th>
                  <th scope="col" className={thClass}>
                    Year ended
                  </th>
                  <th scope="col" className={thClass}>
                    My role
                  </th>
                  <th scope="col" className={`${thClass} pr-5`}>
                    Status
                  </th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.client} className={`${tbodyClass} border-b border-slate-200 last:border-b-0`}>
                  {g.engagements.map((e, i) => (
                    // The whole row is clickable; the link in the first cell is what keyboards and screen readers use.
                    <tr key={e.id} className="group relative transition-colors hover:bg-navy-50 focus-within:bg-navy-50">
                      <td className={`${tdClass} pl-5`}>
                        {i === 0 ? <span className="font-semibold text-navy-950">{g.client}</span> : <span className="sr-only">{g.client}</span>}
                      </td>
                      <td className={tdClass}>
                        <Link
                          href={`/engagements/${e.id}`}
                          className="font-medium text-navy-700 underline decoration-navy-300 underline-offset-2 after:absolute after:inset-0 group-hover:text-navy-950 group-hover:decoration-navy-700 focus-visible:outline-none focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-navy-600"
                        >
                          FY{e.reporting_year}
                          <span className="sr-only">, open {g.client}</span>
                        </Link>
                      </td>
                      <td className={`${tdClass} text-slate-800`}>{longDate(e.year_end)}</td>
                      <td className={`${tdClass} text-slate-800`}>{e.myRole ? roleLabel[e.myRole] : "Firm admin"}</td>
                      <td className={`${tdClass} pr-5`}>{e.status === "completed" ? <Badge tone="green">Completed</Badge> : <Badge tone="blue">Open</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </div>
    </Page>
  );
}
