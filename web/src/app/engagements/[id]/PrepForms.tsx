"use client";

import { useActionState, useState, useTransition } from "react";
import { dispositionAction, runAction, uploadAction, type PrepState } from "./prep-actions";
import { buttonClass, inputClass, Notice, secondaryButtonClass } from "@/app/components/ui";
import type { SlotId } from "@/lib/engine";

export function Result({ state }: { state: PrepState }) {
  if (!state) return null;
  return state.error ? <Notice kind="error">{state.error}</Notice> : <Notice kind="info">{state.ok}</Notice>;
}

export function UploadForm({ engagementId, slot, multiple, accept }: { engagementId: string; slot: SlotId; multiple: boolean; accept: string }) {
  const [state, action, pending] = useActionState(uploadAction.bind(null, engagementId, slot), null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="file" name="files" multiple={multiple} accept={accept} required className="text-sm" />
      <button className={secondaryButtonClass} disabled={pending}>
        {pending ? "Uploading…" : "Upload"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function RunButton({ engagementId }: { engagementId: string }) {
  const [state, setState] = useState<PrepState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-3">
      <button className={buttonClass} disabled={pending} onClick={() => start(async () => setState(await runAction(engagementId)))}>
        {pending ? "Running…" : "Run"}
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
      <select name="outcome" className={inputClass} defaultValue={fluctuation ? "explained" : "corrected-by-client"}>
        {OUTCOMES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <input name="note" placeholder={fluctuation ? "Explanation of the fluctuation" : "Note"} className={`${inputClass} min-w-64 flex-1`} required />
      <input name="source" placeholder="Source (e.g. client email 3 Dec)" className={`${inputClass} w-56`} />
      <button className={secondaryButtonClass} disabled={pending}>
        Record
      </button>
      <Result state={state} />
    </form>
  );
}
