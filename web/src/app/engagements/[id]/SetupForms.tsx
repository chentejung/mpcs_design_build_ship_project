"use client";

import { useActionState, useState } from "react";
import { addMember, completeEngagement, removeMember, updateSettings, type ActionState } from "./actions";
import { buttonClass, inputClass, LabeledInput, Notice, secondaryButtonClass } from "@/app/components/ui";
import type { Engagement } from "@/lib/platform/engagements";
import { english } from "@/app/components/forms";

function Result({ state }: { state: ActionState }) {
  if (!state) return null;
  return state.error ? <Notice kind="error">{state.error}</Notice> : <Notice kind="info">{state.ok}</Notice>;
}

export function SettingsForm({ engagement, editable }: { engagement: Engagement; editable: boolean }) {
  const [state, action, pending] = useActionState(updateSettings.bind(null, engagement.id), null);
  const e = engagement;
  return (
    <form action={action} className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <LabeledInput label="Period start" value={e.period_start} disabled />
      <LabeledInput label="Year-end" value={e.year_end} disabled />
      <LabeledInput label="Framework" value={e.framework} disabled hint="Locked once the engagement is created." />
      <LabeledInput label="Currency" name="currency" defaultValue={e.currency} disabled={!editable} required />
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Presentation unit</span>
        <select name="presentation_unit" defaultValue={String(e.presentation_unit)} disabled={!editable} className={inputClass}>
          <option value="1">Whole currency units</option>
          <option value="1000">Thousands</option>
        </select>
      </label>
      <LabeledInput label="Performance materiality" name="performance_materiality" type="number" step="0.01" defaultValue={e.performance_materiality} disabled={!editable} required />
      <LabeledInput
        label="Clearly trivial threshold"
        name="clearly_trivial"
        type="number"
        step="0.01"
        defaultValue={e.clearly_trivial}
        disabled={!editable}
        hint="Ranks flags that need judgement; never lets a difference pass."
        required
      />
      <LabeledInput label="Fluctuation threshold (%)" name="fluctuation_percent" type="number" step="0.01" defaultValue={e.fluctuation_percent} disabled={!editable} required />
      <LabeledInput label="Fluctuation threshold (amount)" name="fluctuation_amount" type="number" step="0.01" defaultValue={e.fluctuation_amount} disabled={!editable} required />
      <label className="col-span-full flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
        <input type="checkbox" name="is_group" defaultChecked={e.is_group} disabled={!editable} className="mt-0.5 h-4 w-4 accent-navy-800" />
        <span>
          <span className="font-medium">Group (consolidated financial statements)</span>
          <span className="block text-slate-700">The client is a parent reporting for its group from a consolidated trial balance: the statements are titled &quot;Consolidated statement of …&quot;.</span>
        </span>
      </label>
      {editable && (
        <div className="col-span-full flex items-center gap-3">
          <button className={buttonClass} disabled={pending}>
            Save settings
          </button>
          <Result state={state} />
        </div>
      )}
    </form>
  );
}

const roleLabel = { manager: "Engagement manager", preparer: "Preparer", reviewer: "Reviewer" } as const;

export function TeamPanel({ engagement, people, editable }: { engagement: Engagement; people: { id: string; full_name: string }[]; editable: boolean }) {
  const [state, action, pending] = useActionState(addMember.bind(null, engagement.id), null);
  const onTeam = new Set(engagement.members.map((m) => m.user_id));
  const candidates = people.filter((p) => !onTeam.has(p.id));
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-slate-100 text-sm">
        {engagement.members.map((m) => (
          <li key={m.user_id} className="flex items-center justify-between py-2">
            <span>
              {m.full_name} · {m.employee_id}
            </span>
            <span className="flex items-center gap-3 text-slate-700">
              {roleLabel[m.role]}
              {editable && m.role !== "manager" && (
                <button type="button" className={secondaryButtonClass} onClick={() => removeMember(engagement.id, m.user_id)}>
                  Remove
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {editable && (
        <form action={action} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Add to the team</span>
            <select {...english} name="user_id" required className={inputClass}>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </label>
          <select name="role" className={inputClass} defaultValue="preparer">
            <option value="preparer">Preparer</option>
            <option value="reviewer">Reviewer</option>
          </select>
          <button className={buttonClass} disabled={pending || candidates.length === 0}>
            Add
          </button>
          <Result state={state} />
        </form>
      )}
    </div>
  );
}

/** Two steps, in the page (the browser's own confirm dialog follows its language). */
export function CompleteButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(completeEngagement.bind(null, id), null);
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass} onClick={() => setAsking(true)}>
          Complete engagement…
        </button>
        <Result state={state} />
      </div>
    );
  return (
    <form action={action} className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm text-amber-950">Complete the engagement? It becomes read-only for everyone, and its closing balances become next year&apos;s opening balances. This can&apos;t be undone.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className={buttonClass} disabled={pending}>
          {pending ? "Completing…" : "Yes, complete the engagement"}
        </button>
        <button type="button" className={secondaryButtonClass} disabled={pending} onClick={() => setAsking(false)}>
          Cancel
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
