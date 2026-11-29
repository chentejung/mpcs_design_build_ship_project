"use client";

import { useState, useTransition } from "react";
import { buttonClass, inputClass, Notice, secondaryButtonClass } from "@/app/components/ui";
import { Result } from "./PrepForms";
import type { PrepState } from "./prep-actions";

export type MappingRow = {
  id: string;
  /** Main label, e.g. the header, account or journal line. */
  label: string;
  /** Extra context shown under the label and sent to the AI. */
  detail?: string;
  options: string[];
  value: string | null;
  /** confirmed (saved earlier), exact/synonym/rule (matched by rules, not yet saved), or null. */
  source: string | null;
};

type SavedSource = "rule" | "ai" | "manual";
type Row = MappingRow & { reasoning?: string; saveAs?: SavedSource };

const sourceLabel: Record<string, string> = {
  confirmed: "Confirmed",
  exact: "Same name",
  synonym: "Rule",
  rule: "Rule",
  ai: "AI suggestion",
  manual: "Chosen by hand",
};

/**
 * A table of items to map to targets. Rule matches arrive pre-filled; AI suggestions need the
 * auditor to keep or change them; Save confirms everything shown.
 */
export function MappingTable({
  engagementId,
  kind,
  rows: initial,
  save,
  editable,
  optionLabels = {},
  aiEnabled = true,
}: {
  engagementId: string;
  kind: "columns" | "accounts" | "classifications";
  rows: MappingRow[];
  save: (rows: { id: string; value: string; source: SavedSource; reasoning?: string }[]) => Promise<PrepState>;
  editable: boolean;
  /** Display labels for options (plain data: functions can't cross to a client component). */
  optionLabels?: Record<string, string>;
  aiEnabled?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(initial.map((r) => ({ ...r, saveAs: r.source === "synonym" || r.source === "rule" ? "rule" : undefined })));
  const [state, setState] = useState<PrepState>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [asking, startAsk] = useTransition();

  const unresolved = rows.filter((r) => !r.value);
  const pending = rows.filter((r) => r.source !== "confirmed" || r.saveAs === "manual");

  function choose(id: string, value: string) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, value: value || null, source: "manual", saveAs: "manual", reasoning: undefined } : r)));
  }

  function suggest() {
    startAsk(async () => {
      setAiMessage(null);
      const ask = rows.filter((r) => !r.value);
      const targets = [...new Set(ask.flatMap((r) => r.options))];
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ engagementId, kind, items: ask.map((r) => ({ id: r.id, text: `${r.label}${r.detail ? ` — ${r.detail}` : ""}` })), targets }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setAiMessage(json.error ?? "No suggestions available; choose by hand.");
      const byId = new Map<string, { target: string; reasoning: string }>(json.suggestions.map((s: { id: string; target: string; reasoning: string }) => [s.id, s]));
      setRows((rs) =>
        rs.map((r) => {
          const s = byId.get(r.id);
          return s && !r.value && r.options.includes(s.target) ? { ...r, value: s.target, source: "ai", saveAs: "ai", reasoning: s.reasoning } : r;
        }),
      );
      setAiMessage(byId.size ? `${byId.size} suggestion(s) filled in. Check each one before confirming.` : "The AI had no confident suggestion; choose by hand.");
    });
  }

  function confirm() {
    startSave(async () => {
      const toSave = rows
        .filter((r) => r.value && (r.source !== "confirmed" || r.saveAs) && r.source !== "exact")
        .map((r) => ({ id: r.id, value: r.value!, source: (r.saveAs ?? "manual") as SavedSource, reasoning: r.reasoning }));
      setState(await save(toSave));
    });
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className={r.value ? "" : "bg-amber-50/50"}>
                <td className="py-2 pr-3 align-top">
                  <div className="font-medium">{r.label}</div>
                  {r.detail && <div className="text-xs text-slate-500">{r.detail}</div>}
                  {r.reasoning && <div className="mt-1 text-xs text-blue-800">AI: {r.reasoning}</div>}
                </td>
                <td className="w-80 py-2 pr-3 align-top">
                  <select className={`${inputClass} w-full`} value={r.value ?? ""} disabled={!editable} onChange={(e) => choose(r.id, e.target.value)}>
                    <option value="">— choose —</option>
                    {r.options.map((o) => (
                      <option key={o} value={o}>
                        {optionLabels[o] ?? o}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="w-32 py-2 align-top text-xs text-slate-500">{r.source ? sourceLabel[r.source] : "Not mapped"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          {aiEnabled && unresolved.length > 0 && (
            <button type="button" className={secondaryButtonClass} disabled={asking} onClick={suggest}>
              {asking ? "Asking…" : `Suggest ${unresolved.length} with AI`}
            </button>
          )}
          <button type="button" className={buttonClass} disabled={saving || !pending.length} onClick={confirm}>
            {saving ? "Saving…" : "Confirm"}
          </button>
          {unresolved.length > 0 && <span className="text-sm text-amber-900">{unresolved.length} still to map</span>}
          <Result state={state} />
        </div>
      )}
      {aiMessage && <Notice kind="info">{aiMessage}</Notice>}
    </div>
  );
}
