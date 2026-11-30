import { Card } from "@/app/components/ui";
import { loadEngagement } from "./context";
import { CompleteButton, SettingsForm, TeamPanel } from "./SetupForms";

/** Per-user data read at request time: navigating here may wait for it. */
export const instant = false;

export default async function Setup({ params }: PageProps<"/engagements/[id]">) {
  const { id } = await params;
  const { supabase, engagement, isManager } = await loadEngagement(id);
  const editable = isManager && engagement.status === "open";
  const { data: people } = editable ? await supabase.from("profiles").select("id, full_name").order("full_name") : { data: [] };

  return (
    <div className="space-y-6">
      <Card title="Engagement settings">
        {!editable && <p className="mb-3 text-sm text-slate-600">Only the engagement manager can change these, and only while the engagement is open.</p>}
        <SettingsForm engagement={engagement} editable={editable} />
      </Card>
      <Card title="Engagement team">
        <TeamPanel engagement={engagement} people={people ?? []} editable={editable} />
      </Card>
      {editable && (
        <Card title="Complete the engagement">
          <p className="mb-3 text-sm text-slate-600">When the audit is finished: the engagement becomes read-only and the latest run&apos;s closing balances become next year&apos;s opening balances. The latest run must have passed the stop rule.</p>
          <CompleteButton id={id} />
        </Card>
      )}
    </div>
  );
}
