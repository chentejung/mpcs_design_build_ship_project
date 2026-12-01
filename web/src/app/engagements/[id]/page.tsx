import { Card } from "@/app/components/ui";
import { STATEMENTS_TEMPLATE_INFO } from "@/lib/platform/cycles";
import { loadEngagement } from "./context";
import { CompleteButton, SettingsForm, TeamPanel } from "./SetupForms";
import { StepNav } from "./StepNav";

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
        {!editable && <p className="mb-3 text-sm text-slate-700">Only the engagement manager can change these, and only while the engagement is open.</p>}
        <SettingsForm engagement={engagement} editable={editable} />
      </Card>
      <Card title="Statements template">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="font-medium text-slate-900">Template</dt>
            <dd className="text-slate-800">{STATEMENTS_TEMPLATE_INFO.name}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Version</dt>
            <dd className="text-slate-800">{STATEMENTS_TEMPLATE_INFO.version}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Framework</dt>
            <dd className="text-slate-800">{STATEMENTS_TEMPLATE_INFO.basis}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-slate-700">Read-only: the firm&apos;s methodology team configures the template the client-prepared statements are compared against.</p>
      </Card>
      <Card title="Engagement team">
        <TeamPanel engagement={engagement} people={people ?? []} editable={editable} />
      </Card>
      {editable && (
        <Card title="Complete the engagement">
          <p className="mb-3 text-sm text-slate-700">When the audit is finished: the engagement becomes read-only and the latest run&apos;s closing balances become next year&apos;s opening balances. The latest run must have passed the stop rule.</p>
          <CompleteButton id={id} />
        </Card>
      )}
      <StepNav id={id} slug="" />
    </div>
  );
}
