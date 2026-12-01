"use client";

import { useActionState, useState } from "react";
import { createClientAction, openEngagementAction, type ActionState } from "./actions";
import { buttonClass, inputClass, LabeledInput, Notice } from "../components/ui";
import { english } from "../components/forms";

const DATE_PATTERN = "\\d{4}-\\d{2}-\\d{2}";
const DATE_TITLE = "Use the format YYYY-MM-DD, for example 2026-12-31.";

function Result({ state }: { state: ActionState }) {
  if (!state) return null;
  return state.error ? <Notice kind="error">{state.error}</Notice> : <Notice kind="info">{state.ok}</Notice>;
}

export function NewClientForm() {
  const [state, action, pending] = useActionState(createClientAction, null);
  return (
    <form action={action} className="flex items-end gap-3">
      <LabeledInput label="Client name" name="name" required />
      <button className={buttonClass} disabled={pending}>
        Create client
      </button>
      <Result state={state} />
    </form>
  );
}

export function OpenEngagementForm({ clients, people }: { clients: { id: string; name: string }[]; people: { id: string; full_name: string }[] }) {
  const [state, action, pending] = useActionState(openEngagementAction, null);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  return (
    <form action={action} className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Client</span>
        <select {...english} name="client_id" required className={inputClass}>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <LabeledInput label="Reporting year" name="reporting_year" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} required />
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Engagement manager</span>
        <select {...english} name="manager_id" required className={inputClass}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
      </label>
      {/* Plain text in YYYY-MM-DD: a date picker shows the browser's language and date format. */}
      <LabeledInput key={`s${year}`} label="Period start" name="period_start" defaultValue={`${year}-01-01`} placeholder="YYYY-MM-DD" pattern={DATE_PATTERN} title={DATE_TITLE} hint="YYYY-MM-DD" required />
      <LabeledInput key={`e${year}`} label="Year-end" name="year_end" defaultValue={`${year}-12-31`} placeholder="YYYY-MM-DD" pattern={DATE_PATTERN} title={DATE_TITLE} hint="YYYY-MM-DD" required />
      <LabeledInput label="Framework" name="framework" value="IFRS" disabled hint="Locked once the engagement is created." />
      <LabeledInput label="Currency" name="currency" defaultValue="GBP" pattern="[A-Za-z]{3}" title="Use a three-letter currency code, for example GBP." required />
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Presentation unit</span>
        <select name="presentation_unit" className={inputClass} defaultValue="1">
          <option value="1">Whole currency units</option>
          <option value="1000">Thousands</option>
        </select>
      </label>
      <LabeledInput label="Performance materiality" name="performance_materiality" type="number" step="0.01" min="0.01" required />
      <LabeledInput label="Clearly trivial threshold" name="clearly_trivial" type="number" step="0.01" min="0" required />
      <LabeledInput label="Fluctuation threshold (%)" name="fluctuation_percent" type="number" step="0.01" defaultValue="10" required />
      <LabeledInput label="Fluctuation threshold (amount)" name="fluctuation_amount" type="number" step="0.01" required />
      <label className="col-span-full flex items-start gap-2.5 text-sm">
        <input type="checkbox" name="is_group" className="mt-0.5 h-4 w-4 accent-navy-800" />
        <span>
          <span className="font-medium">Group (consolidated financial statements)</span>
          <span className="block text-slate-700">The client reports for its group from a consolidated trial balance. The engagement manager can change this later.</span>
        </span>
      </label>
      <div className="col-span-full flex items-center gap-3">
        <button className={buttonClass} disabled={pending || clients.length === 0}>
          Open engagement
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function InviteForm() {
  const [state, setState] = useState<ActionState>(null);
  const [pending, setPending] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setPending(true);
    const res = await fetch("/api/invitations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setPending(false);
    if (res.ok) {
      form.reset();
      setState({ ok: `Invitation sent to ${json.invited}.` });
    } else setState({ error: json.error ?? "The invitation couldn't be sent." });
  }
  return (
    <form onSubmit={onSubmit} className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <LabeledInput label="Email" name="email" type="email" required />
      <LabeledInput label="Full name" name="fullName" required />
      <LabeledInput label="Employee ID" name="employeeId" required />
      <div className="flex items-end">
        <button className={buttonClass} disabled={pending}>
          Send invitation
        </button>
      </div>
      <div className="col-span-full">
        <Result state={state} />
      </div>
    </form>
  );
}
