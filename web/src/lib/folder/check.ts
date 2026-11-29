// Compares a recorded run with a fixture's answer key: the outcome, every stop-rule difference,
// every judgement flag and every statement difference, with nothing missing and nothing extra.
import type { AnswerKey } from "@/lib/engine/fixtures";
import type { RunRecord } from "./run";

type Item = { kind: string; label: string; difference: number };
export type CheckSection = { name: string; found: number; expected: number; missing: Item[]; unexpected: Item[] };
export type CheckReport = { ok: boolean; outcome: { expected: string; actual: string }; sections: CheckSection[] };

function compare(name: string, expected: Item[], actual: Item[]): CheckSection {
  const left = [...actual];
  const missing: Item[] = [];
  for (const e of expected) {
    const i = left.findIndex((a) => a.kind === e.kind && a.label === e.label && Math.abs(a.difference - e.difference) < 0.005);
    if (i < 0) missing.push(e);
    else left.splice(i, 1);
  }
  return { name, found: expected.length - missing.length, expected: expected.length, missing, unexpected: left };
}

const label = (lineItem: string | null, movement: string | null) => [lineItem ?? "Journals", movement].filter(Boolean).join(" | ");

export function checkAgainstAnswerKey(record: RunRecord, key: AnswerKey): CheckReport {
  const r = record.result;
  const done = r.outcome === "refused" ? null : r;
  const sections = [
    compare(
      "Differences (stop rule)",
      key.differences.map((d) => ({ kind: d.kind, label: label(d.lineItem, d.movement), difference: d.difference })),
      (done?.differences ?? []).map((d) => ({ kind: d.kind, label: label(d.lineItem, d.movement), difference: d.difference })),
    ),
    compare(
      "Judgement flags",
      key.judgementFlags.map((d) => ({ kind: d.kind, label: label(d.lineItem, d.movement), difference: d.difference })),
      (done?.judgementFlags ?? []).map((d) => ({ kind: d.kind, label: label(d.lineItem, d.movement), difference: d.difference })),
    ),
    compare(
      "Statement differences",
      key.statementDifferences.map((d) => ({ kind: d.kind, label: `${d.statement} | ${d.lineItem}`, difference: d.difference })),
      (done?.statements.differences ?? []).map((d) => ({ kind: d.kind, label: `${d.statement} | ${d.lineItem}`, difference: d.difference })),
    ),
  ];
  const ok = r.outcome === key.outcome && sections.every((s) => !s.missing.length && !s.unexpected.length);
  return { ok, outcome: { expected: key.outcome, actual: r.outcome }, sections };
}

export function renderCheckReport(report: CheckReport): string {
  const out = [`Outcome: ${report.outcome.actual} (expected ${report.outcome.expected}) ${report.outcome.actual === report.outcome.expected ? "✓" : "✗"}`];
  for (const s of report.sections) {
    out.push(`${s.name}: ${s.found}/${s.expected} found, ${s.unexpected.length} unexpected ${!s.missing.length && !s.unexpected.length ? "✓" : "✗"}`);
    for (const m of s.missing) out.push(`  MISSING ${m.kind} | ${m.label} | ${m.difference}`);
    for (const u of s.unexpected) out.push(`  EXTRA   ${u.kind} | ${u.label} | ${u.difference}`);
  }
  out.push(report.ok ? "Matches the answer key." : "Does not match the answer key.");
  return out.join("\n");
}
