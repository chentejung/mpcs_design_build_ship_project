import Link from "next/link";
import { redirect } from "next/navigation";
import { Page } from "./components/AppHeader";
import { Badge, Card } from "./components/ui";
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

  return (
    <Page>
      <h1 className="text-2xl font-semibold">My engagements</h1>
      <p className="mt-1 text-sm text-slate-600">Only engagements whose team you are on are shown.</p>
      <div className="mt-6 space-y-4">
        {groups.length === 0 && (
          <Card>
            <p className="text-sm text-slate-600">You aren&apos;t on any engagement team yet. Your firm admin or an engagement manager adds you.</p>
          </Card>
        )}
        {groups.map((g) => (
          <Card key={g.client} title={g.client}>
            <ul className="divide-y divide-slate-100">
              {g.engagements.map((e) => (
                <li key={e.id}>
                  <Link href={`/engagements/${e.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-slate-50">
                    <span className="font-medium">FY{e.reporting_year}</span>
                    <span className="text-sm text-slate-600">Year ended {e.year_end}</span>
                    <span className="text-sm text-slate-600">{e.myRole ? roleLabel[e.myRole] : "Firm admin"}</span>
                    {e.status === "completed" ? <Badge tone="green">Completed</Badge> : <Badge tone="blue">Open</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </Page>
  );
}
