"use client";

import { useState, useTransition } from "react";
import { buttonClass, doneButtonClass, inputClass, Notice, secondaryButtonClass } from "@/app/components/ui";
import type { PrepState } from "./prep-actions";
import { noteComposition, type TargetGroup } from "@/lib/platform/notes";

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
  /** Rows with a group get a heading above the first of them (e.g. the file a column is in). */
  group?: string;
  /** Why the rules propose this value (shown under the row until the auditor changes it). */
  note?: string;
};

type SavedSource = "rule" | "ai" | "manual";
type Row = MappingRow & { reasoning?: string; saveAs?: SavedSource; /** Changed on this page since it loaded. */ touched?: boolean };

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
 * auditor to keep or change them; Confirm saves everything shown and confirms the step, even when
 * nothing needed changing.
 */
export function MappingTable({
  engagementId,
  kind,
  rows: initial,
  save,
  editable,
  optionLabels = {},
  aiEnabled = true,
  confirmed = false,
  requireAll = true,
  confirmLabel = "Confirm",
  optionGroups,
  composition,
}: {
  engagementId: string;
  kind: "columns" | "accounts" | "classifications";
  rows: MappingRow[];
  save: (rows: { id: string; value: string; source: SavedSource; reasoning?: string }[]) => Promise<PrepState>;
  editable: boolean;
  /** Display labels for options (plain data: functions can't cross to a client component). */
  optionLabels?: Record<string, string>;
  aiEnabled?: boolean;
  /** The step is confirmed for today's files: the button shows "Confirmed" until something changes. */
  confirmed?: boolean;
  /** False when rows may stay unmapped (extra columns the examination doesn't read). */
  requireAll?: boolean;
  confirmLabel?: string;
  /** Options shown under headings (an optgroup each), e.g. the note lines under their face caption. */
  optionGroups?: { label: string; options: string[] }[];
  /** Account mapping: show which accounts each note line is made of, as the rows stand (row id = account). */
  composition?: { groups: TargetGroup[]; names: Record<string, string> };
}) {
  const [rows, setRows] = useState<Row[]>(initial.map((r) => ({ ...r, saveAs: r.source === "synonym" || r.source === "rule" ? "rule" : r.source === "ai" ? "ai" : undefined })));
  const [state, setState] = useState<PrepState>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [asking, startAsk] = useTransition();

  const unresolved = rows.filter((r) => !r.value);
  const changed = rows.some((r) => r.touched);
  const blocked = requireAll && unresolved.length > 0;

  function choose(id: string, value: string) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, value: value || null, source: "manual", saveAs: "manual", reasoning: undefined, touched: true } : r)));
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
          return s && !r.value && r.options.includes(s.target) ? { ...r, value: s.target, source: "ai", saveAs: "ai", reasoning: s.reasoning, touched: true } : r;
        }),
      );
      setAiMessage(byId.size ? `${byId.size} suggestion(s) filled in. Check each one before confirming.` : "The AI had no confident suggestion; choose by hand.");
    });
  }

  function confirm() {
    startSave(async () => {
      const toSave = rows
        // Rows saved earlier and left alone stay as they are (with their AI reasoning).
        .filter((r) => r.value && r.source !== "exact" && (r.touched || r.saveAs === "rule"))
        .map((r) => ({ id: r.id, value: r.value!, source: (r.saveAs ?? "manual") as SavedSource, reasoning: r.reasoning }));
      setState(await save(toSave));
    });
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => [
              r.group && r.group !== rows[i - 1]?.group ? (
                <tr key={`group:${r.group}`} className="bg-slate-100">
                  <th colSpan={3} scope="colgroup" className="px-2 py-1.5 text-left text-sm font-semibold text-slate-900">
                    {r.group}
                  </th>
                </tr>
              ) : null,
              <tr key={r.id} className={r.value ? "" : requireAll ? "bg-amber-50" : ""}>
                <td className="py-2 pr-3 pl-2 align-top">
                  <div className="font-medium">{r.label}</div>
                  {r.detail && <div className="text-xs text-slate-600">{r.detail}</div>}
                  {r.reasoning && <div className="mt-1 text-xs text-navy-700">AI: {r.reasoning}</div>}
                  {r.note && r.source === "rule" && (
                    <div className="mt-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-950">
                      <span aria-hidden>⚠ </span>Suggested by rule: {r.note}
                    </div>
                  )}
                </td>
                <td className="w-80 py-2 pr-3 align-top">
                  <select aria-label={`Map ${r.label}`} className={`${inputClass} w-full`} value={r.value ?? ""} disabled={!editable} onChange={(e) => choose(r.id, e.target.value)}>
                    <option value="">{requireAll ? "— choose —" : "— not used —"}</option>
                    {optionGroups
                      ? [
                          ...optionGroups
                            .map((g) => ({ ...g, options: g.options.filter((o) => r.options.includes(o)) }))
                            .filter((g) => g.options.length)
                            .map((g) => (
                              <optgroup key={g.label} label={g.label}>
                                {g.options.map((o) => (
                                  <option key={o} value={o}>
                                    {optionLabels[o] ?? o}
                                  </option>
                                ))}
                              </optgroup>
                            )),
                          ...r.options
                            .filter((o) => !optionGroups.some((g) => g.options.includes(o)))
                            .map((o) => (
                              <option key={o} value={o}>
                                {optionLabels[o] ?? o}
                              </option>
                            )),
                        ]
                      : r.options.map((o) => (
                          <option key={o} value={o}>
                            {optionLabels[o] ?? o}
                          </option>
                        ))}
                  </select>
                </td>
                <td className="w-32 py-2 align-top text-xs text-slate-700">{r.source ? sourceLabel[r.source] : requireAll ? "Not mapped" : "Not used"}</td>
              </tr>,
            ])}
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
          {confirmed && !changed && !saving ? (
            <span className={doneButtonClass} role="status">
              <span aria-hidden="true">✓</span> Confirmed
            </span>
          ) : (
            <button type="button" className={buttonClass} disabled={saving || blocked} onClick={confirm}>
              {saving ? "Confirming…" : confirmLabel}
            </button>
          )}
          {blocked && <span className="text-sm font-medium text-amber-900">{unresolved.length} still to map before you can confirm</span>}
          {state?.error && <Notice kind="error">{state.error}</Notice>}
          {state?.ok && !changed && <Notice kind="info">{state.ok}</Notice>}
        </div>
      )}
      {aiMessage && <Notice kind="info">{aiMessage}</Notice>}
      {composition && <NoteCompositionView rows={rows} composition={composition} />}
    </div>
  );
}

/** "Classified under each note line": the accounts each note line is made of, as the table stands. */
function NoteCompositionView({ rows, composition }: { rows: Row[]; composition: { groups: TargetGroup[]; names: Record<string, string> } }) {
  const { notes, unmapped } = noteComposition(
    rows.map((r) => ({ account: r.id, name: composition.names[r.id] ?? "", target: r.value })),
    composition.groups,
  );
  return (
    <section aria-labelledby="note-composition" className="mt-6 border-t border-slate-200 pt-4">
      <h3 id="note-composition" className="text-base font-semibold text-navy-950">
        Classified under each note line
      </h3>
      <p className="mt-0.5 text-sm text-slate-700">How the statements will present these accounts: each face caption and note line with the accounts mapped to it. Check the composition before you confirm.</p>
      {unmapped.length > 0 && (
        <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <span aria-hidden="true">⚠ </span>Not yet classified: {unmapped.map((a) => `${a.account} ${a.name}`.trim()).join(", ")}.
        </p>
      )}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {notes.map((n) => (
          <div key={`${n.statement}|${n.note}`} className="rounded-md border border-slate-200 bg-white">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
              <span className="text-sm font-semibold text-navy-950">{n.note}</span>
              <span className="text-xs text-slate-600">{n.statement}</span>
            </div>
            <dl className="divide-y divide-slate-100 px-3 text-sm">
              {n.lines.map((l) => (
                <div key={l.target} className="py-1.5">
                  <dt className="font-medium text-slate-900">{l.target}</dt>
                  <dd className="text-slate-700">{l.accounts.map((a) => `${a.account} ${a.name}`.trim()).join(" · ")}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
