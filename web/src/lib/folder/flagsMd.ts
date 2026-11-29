// flags.md: the run's results for the auditor and the orchestrator, in reading order.
import type { Candidate, Difference, JudgementFlag, Rank, SourceRef, StatementDifference } from "@/lib/engine";
import { RANK_LABELS, sourceText } from "@/lib/export/workpapers";
import type { RunRecord } from "./run";

export const money = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const RANKS: Rank[] = ["above-pm", "between", "clearly-trivial"];
const sources = (s: SourceRef[]) => (s.length ? `Sources: ${s.slice(0, 5).map(sourceText).join("; ")}${s.length > 5 ? `; and ${s.length - 5} more (run.json lists every source)` : ""}` : "");
const candidateText = (c: Candidate) =>
  `${c.matched ? "✓" : "·"} ${c.test}${c.amount != null ? ` (${money(c.amount)})` : ""}: ${c.note}${c.entries?.length ? ` Entries: ${c.entries.join(", ")}.` : ""}`;

function item(md: string[], f: Difference | JudgementFlag | StatementDifference, narrative: string | undefined) {
  const title = "statement" in f ? `${f.statement}: ${f.lineItem}` : `${f.lineItem ?? "Journals"}${f.movement ? ` — ${f.movement}` : ""}`;
  md.push(`### ${title} (${f.kind})`, "");
  md.push(`Key: \`${f.key}\``, "");
  md.push(f.description, "");
  const unclassified = "restsOnUnclassified" in f && f.restsOnUnclassified ? " · rests on Unclassified lines" : "";
  md.push(`Expected ${money(f.expected)} · Actual ${money(f.actual)} · **Difference ${money(f.difference)}**${unclassified}`, "");
  if ("candidates" in f && f.candidates.length) {
    md.push("Explanations tested:", ...f.candidates.map((c) => `- ${candidateText(c)}`), "");
  }
  if (narrative) md.push(`**Explanation:** ${narrative}`, "");
  const s = sources(f.sources);
  if (s) md.push(s, "");
}

export function renderFlagsMd(record: RunRecord): string {
  const r = record.result;
  const s = record.settings;
  const n = record.narratives;
  const md: string[] = [`# Run ${record.runId}`, ""];
  const settingsLine = s
    ? `year ended ${s.yearEnd} · ${record.framework ?? "framework not set"} · presentation unit ${s.presentationUnit === 1000 ? "thousands" : "whole currency units"} · performance materiality ${money(s.performanceMateriality)} · clearly trivial ${money(s.clearlyTrivial)} · fluctuations above ${s.fluctuationPercent}% and ${money(s.fluctuationAmount)}`
    : "settings not readable";
  md.push(`**${record.client}**, ${settingsLine}. Recorded ${record.recordedAt} by ${record.startedBy}.`, "");

  if (r.outcome === "refused") {
    md.push("**Outcome: refused.** Preparation is incomplete, so nothing was examined. Fix every problem below and run again.", "");
    md.push(...r.problems.map((p) => `- ${p.message}${p.code ? ` (${p.code})` : ""}`), "");
    md.push(...filesUsed(record));
    return md.join("\n");
  }

  if (r.outcome === "stopped") {
    md.push(
      `**Outcome: stopped by the stop rule.** ${r.differences.length} difference(s) in opening balances, line-item schedules, the trial balance or the cross-checks. Any non-zero difference means the client-prepared statements are not examined in this run, whatever its size; every such difference is reported below first.`,
      "",
    );
  } else {
    md.push(
      `**Outcome: statements examined.** Nothing differs in opening balances, line-item schedules, the trial balance or the cross-checks, so the client-prepared statements were compared: ${r.statements.differences.length} statement difference(s).`,
      "",
    );
  }
  const needing = r.fluctuations.filter((f) => f.needsExplanation);
  md.push(
    `| Differences that must be fixed | Statement differences | Judgement flags (${RANKS.map((k) => RANK_LABELS[k].toLowerCase()).join(" / ")}) | Fluctuations needing explanation |`,
    "|---:|---:|---:|---:|",
    `| ${r.differences.length} | ${r.statements.differences.length} | ${RANKS.map((k) => r.judgementFlags.filter((f) => f.rank === k).length).join(" / ")} | ${needing.length} |`,
    "",
  );

  md.push(`## Differences that must be fixed (${r.differences.length})`, "");
  if (!r.differences.length) md.push("None: every check before the statements agrees to the cent.", "");
  for (const d of r.differences) item(md, d, n[d.key]);

  md.push(`## Statement differences (${r.statements.differences.length})`, "");
  if (!r.statements.examined) md.push(`Not examined. ${r.statements.reason ?? ""}`.trim(), "");
  else if (!r.statements.differences.length) md.push("None: every presented figure equals the rebuilt figure.", "");
  for (const d of r.statements.differences) item(md, d, n[d.key]);

  if (!r.judgementFlags.length) md.push("## Judgement flags (0)", "", "None.", "");
  for (const rank of RANKS) {
    const flags = r.judgementFlags.filter((f) => f.rank === rank);
    if (!flags.length) continue;
    md.push(`## Judgement flags: ${RANK_LABELS[rank].toLowerCase()} (${flags.length})`, "");
    for (const f of flags) item(md, f, n[f.key]);
  }

  md.push(`## Fluctuations needing explanation (${needing.length})`, "");
  if (!needing.length) md.push("None exceeds both thresholds.", "");
  else {
    md.push("| Statement | Line item | Prior year | Current year | Change | Change % | Key | Explanation |", "|---|---|---:|---:|---:|---:|---|---|");
    for (const f of needing) {
      md.push(`| ${f.statement} | ${f.lineItem} | ${money(f.priorYear)} | ${money(f.currentYear)} | ${money(f.change)} | ${f.changePercent == null ? "n/a" : `${f.changePercent}%`} | \`${f.key}\` | ${n[f.key] ?? ""} |`);
    }
    md.push("");
  }

  const unclassified = r.classifications.filter((c) => c.category === "unclassified");
  if (unclassified.length) {
    md.push(`## Unclassified journal lines (${unclassified.length})`, "", "Lines the auditor deferred stay in Unclassified; the flags that rest on them say so.", "");
    md.push("| Line id | Entry | Date | Description | Amount |", "|---|---|---|---|---:|", ...unclassified.map((c) => `| \`${c.id}\` | ${c.entry} | ${c.date} | ${c.description} | ${money(c.amount)} |`), "");
  }

  md.push("## Coverage", "", "| Statement | Line item | Cycle | Depth |", "|---|---|---|---|", ...r.coverage.map((c) => `| ${c.statement} | ${c.lineItem} | ${c.cycle} | ${c.depth} |`), "");
  if (r.notes.length) md.push("## Notes", "", ...r.notes.map((x) => `- ${x}`), "");

  const review = Object.entries(n).filter(([k]) => k.startsWith("review|"));
  if (review.length) md.push("## Other judgements", "", ...review.map(([k, v]) => `- **${k.slice("review|".length)}**: ${v}`), "");

  md.push(...filesUsed(record));
  return md.join("\n");
}

function filesUsed(record: RunRecord): string[] {
  return ["## Files used", "", ...record.files.map((f) => `- ${f.path} (sha256 ${f.sha256.slice(0, 12)})`), ""];
}
