"use client";

import { useActionState, useState, useTransition } from "react";
import { chooseCyclesAction, confirmStepAction, dispositionAction, runAction, uploadAction, type PrepState } from "./prep-actions";
import { buttonClass, doneButtonClass, inputClass, Notice, secondaryButtonClass } from "@/app/components/ui";
import { english, FileChooser } from "@/app/components/forms";
import { uploadProblem } from "@/lib/platform/uploads";
import type { SlotId } from "@/lib/engine";
import type { ConfirmableStep } from "@/lib/platform/workspace";

export function Result({ state }: { state: PrepState }) {
  if (!state) return null;
  return state.error ? <Notice kind="error">{state.error}</Notice> : <Notice kind="info">{state.ok}</Notice>;
}

/**
 * Upload one file version into a slot. The button turns green ("Uploaded") after a successful
 * upload, until another file is chosen.
 */
export function UploadForm({
  engagementId,
  slot,
  label,
  multiple,
  accept,
  format,
}: {
  engagementId: string;
  slot: SlotId;
  /** The slot's name, for messages. */
  label: string;
  multiple: boolean;
  accept: string;
  format: "xlsx" | "docx" | "any";
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [state, action, pending] = useActionState(async (prev: PrepState, form: FormData): Promise<PrepState> => {
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.name !== "");
    const problem = uploadProblem({ format, label, multiple }, files);
    const result = problem ? { error: problem } : await uploadAction(engagementId, slot, prev, form);
    // React clears the form after every submission, so the chosen names are cleared with it.
    setChosen([]);
    return result;
  }, null);
  const uploaded = !!state?.ok && chosen.length === 0 && !pending;
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <FileChooser
          name="files"
          multiple={multiple}
          accept={accept}
          disabled={pending}
          files={chosen}
          onFiles={(names) => {
            setChosen(names);
          }}
        />
        {uploaded ? (
          <span className={doneButtonClass} role="status">
            <span aria-hidden="true">✓</span> Uploaded
          </span>
        ) : (
          <button className={buttonClass} disabled={pending || chosen.length === 0}>
            {pending ? "Uploading…" : "Upload"}
          </button>
        )}
      </div>
      {state?.error && <Notice kind="error">{state.error}</Notice>}
      {uploaded && state?.ok && <p className="text-sm text-emerald-900">{state.ok}</p>}
    </form>
  );
}

/** Confirms a step as it stands (the rules resolved everything, or nothing needed changing). */
export function ConfirmStepButton({ engagementId, step, confirmed, disabled, label = "Confirm" }: { engagementId: string; step: ConfirmableStep; confirmed: boolean; disabled?: boolean; label?: string }) {
  const [state, setState] = useState<PrepState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {confirmed ? (
        <span className={doneButtonClass} role="status">
          <span aria-hidden="true">✓</span> Confirmed
        </span>
      ) : (
        <button type="button" className={buttonClass} disabled={pending || disabled} onClick={() => start(async () => setState(await confirmStepAction(engagementId, step)))}>
          {pending ? "Confirming…" : label}
        </button>
      )}
      {state?.error && <Notice kind="error">{state.error}</Notice>}
    </div>
  );
}

export type CycleOption = { name: string; deep: boolean; depth: string; lineItems: string[]; files: string[] };

/**
 * The cycles to examine, ticked by the auditor (one or more). Confirming saves the choice; the
 * button shows "Confirmed" until the ticks change.
 */
export function CycleChooser({ engagementId, cycles, chosen, editable }: { engagementId: string; cycles: CycleOption[]; chosen: string[] | null; editable: boolean }) {
  const [ticked, setTicked] = useState<Set<string>>(new Set(chosen ?? []));
  const [state, setState] = useState<PrepState>(null);
  const [pending, start] = useTransition();
  const saved = !!chosen && chosen.length === ticked.size && chosen.every((c) => ticked.has(c));
  const toggle = (name: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="sr-only">Cycles to examine</legend>
        <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
          {cycles.map((c) => {
            const id = `cycle-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            const on = ticked.has(c.name);
            return (
              <li key={c.name} className={`flex gap-3 px-4 py-3 ${on ? "bg-navy-50/60" : ""}`}>
                <input id={id} type="checkbox" className="mt-1 h-4 w-4 accent-navy-800" checked={on} disabled={!editable || pending} onChange={() => toggle(c.name)} aria-describedby={`${id}-detail`} />
                <div className="min-w-0 flex-1">
                  <label htmlFor={id} className="flex flex-wrap items-center gap-2 font-medium text-navy-950">
                    {c.name}
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${c.deep ? "border-navy-200 bg-navy-50 text-navy-900" : "border-slate-300 bg-slate-100 text-slate-800"}`}>{c.depth}</span>
                  </label>
                  <div id={`${id}-detail`} className="mt-1 space-y-0.5 text-sm text-slate-700">
                    <p>Line items: {c.lineItems.join(", ")}.</p>
                    <p>
                      {c.files.length ? (
                        <>
                          Needs {c.files.length} file{c.files.length === 1 ? "" : "s"}: {c.files.join(", ")}.
                        </>
                      ) : (
                        "Needs no extra files in this template version: it gets the trial balance and change analysis checks."
                      )}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          {saved && !pending ? (
            <span className={doneButtonClass} role="status">
              <span aria-hidden="true">✓</span> Confirmed
            </span>
          ) : (
            <button type="button" className={buttonClass} disabled={pending || ticked.size === 0} onClick={() => start(async () => setState(await chooseCyclesAction(engagementId, [...ticked])))}>
              {pending ? "Confirming…" : `Confirm ${ticked.size === 1 ? "1 cycle" : `${ticked.size} cycles`}`}
            </button>
          )}
          {ticked.size === 0 && <span className="text-sm font-medium text-amber-900">Tick at least one cycle.</span>}
          {state?.error && <Notice kind="error">{state.error}</Notice>}
          {state?.ok && saved && <Notice kind="info">{state.ok}</Notice>}
        </div>
      )}
    </div>
  );
}

export function RunButton({ engagementId }: { engagementId: string }) {
  const [state, setState] = useState<PrepState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className={`${buttonClass} px-5 py-2 text-base`} disabled={pending} onClick={() => start(async () => setState(await runAction(engagementId)))}>
        {pending ? "Running…" : "Run the examination"}
      </button>
      <Result state={state} />
    </div>
  );
}

const OUTCOMES = [
  ["corrected-by-client", "Corrected by client"],
  ["explained", "Explained, not a misstatement"],
  ["possible-misstatement", "Possible misstatement (to the summary)"],
] as const;

export function DispositionForm({ engagementId, runId, flagKey, fluctuation }: { engagementId: string; runId: string; flagKey: string; fluctuation?: boolean }) {
  const [state, action, pending] = useActionState(dispositionAction.bind(null, engagementId, runId, flagKey), null);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-start gap-2">
      <label className="sr-only" htmlFor={`${flagKey}-outcome`}>
        Conclusion
      </label>
      <select id={`${flagKey}-outcome`} name="outcome" className={inputClass} defaultValue={fluctuation ? "explained" : "corrected-by-client"}>
        {OUTCOMES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <input
        {...english}
        name="note"
        aria-label={fluctuation ? "Explanation of the fluctuation" : "Note"}
        placeholder={fluctuation ? "Explanation of the fluctuation" : "Note"}
        className={`${inputClass} min-w-64 flex-1`}
        required
      />
      <input name="source" aria-label="Source" placeholder="Source (e.g. client email 3 Dec)" className={`${inputClass} w-56`} />
      <button className={secondaryButtonClass} disabled={pending}>
        {pending ? "Recording…" : "Record"}
      </button>
      {state?.ok && !pending && (
        <span role="status" className="self-center text-sm font-medium text-emerald-900">
          <span aria-hidden="true">✓</span> Recorded
        </span>
      )}
      {state?.error && <Notice kind="error">{state.error}</Notice>}
    </form>
  );
}
