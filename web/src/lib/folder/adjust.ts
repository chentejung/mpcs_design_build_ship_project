// Proposed adjustments (adjustments.json) and adjusted statement figures from a run's statement rows.
// Every amount comes from the run or from the entry the auditor confirmed; nothing is computed by an agent.
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { adjustStatements, type AdjustedRow, type StatementDifference } from "@/lib/engine";
import { money } from "./flagsMd";
import { SIDE_FILES } from "./layout";
import { readRun, resultKeys } from "./run";

/** One proposed adjustment as the auditor confirmed it. */
export type ProposedAdjustment = {
  adjustment: string;
  /** The run whose flag it corrects. */
  run: string;
  flag: string;
  description: string;
  lines: { account: string; debit?: number; credit?: number }[];
  /** Set once the client has posted it, so later runs already include it and it is no longer applied. */
  posted?: boolean;
  recordedAt?: string;
};

export type Disposition = { decision: "accepted" | "rejected"; reason?: string; adjustment?: string; run?: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function readAdjustments(dir: string): ProposedAdjustment[] {
  const file = path.join(path.resolve(dir), SIDE_FILES.adjustments);
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { adjustments: ProposedAdjustment[] }).adjustments ?? [];
}

export function readDispositions(dir: string): Record<string, Disposition> {
  const file = path.join(path.resolve(dir), SIDE_FILES.dispositions);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

const lineAmount = (l: ProposedAdjustment["lines"][number]) => round2((l.debit ?? 0) - (l.credit ?? 0));

/**
 * Validates and appends confirmed adjustments to adjustments.json. Each must name a flag of its
 * run, use accounts of that run's account mapping and balance to the cent. Warns (without refusing)
 * when an entry's amount differs from its flag's difference.
 */
export async function addAdjustments(dir: string, incoming: Omit<ProposedAdjustment, "recordedAt">[]): Promise<{ added: string[]; total: number; warnings: string[] }> {
  const existing = readAdjustments(dir);
  const taken = new Set(existing.map((a) => a.adjustment));
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const a of incoming) {
    if (!a.adjustment) errors.push("Every adjustment needs an id, e.g. ADJ-1.");
    if (taken.has(a.adjustment)) errors.push(`${a.adjustment} already exists in ${SIDE_FILES.adjustments}.`);
    taken.add(a.adjustment);
    let run;
    try {
      run = await readRun(dir, a.run);
    } catch (e) {
      errors.push(`${a.adjustment}: ${(e as Error).message}`);
      continue;
    }
    if (!resultKeys(run.result).has(a.flag)) errors.push(`${a.adjustment}: run ${a.run} has no flag "${a.flag}".`);
    if (!Array.isArray(a.lines) || a.lines.length < 2) {
      errors.push(`${a.adjustment}: a journal entry needs at least two lines.`);
      continue;
    }
    for (const l of a.lines) {
      if (!run.preparation.accountMap[String(l.account)]) errors.push(`${a.adjustment}: account ${l.account} is not in run ${a.run}'s account mapping.`);
      if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0 || lineAmount(l) === 0) errors.push(`${a.adjustment}: each line needs a positive debit or credit (account ${l.account}).`);
    }
    const net = round2(a.lines.reduce((s, l) => s + lineAmount(l), 0));
    if (net !== 0) errors.push(`${a.adjustment} does not balance (debits − credits = ${net}).`);
    if (run.result.outcome !== "refused") {
      const r = run.result;
      const flag = [...r.differences, ...r.judgementFlags, ...r.statements.differences].find((f) => f.key === a.flag);
      const debits = round2(a.lines.reduce((s, l) => s + (l.debit ?? 0), 0));
      if (flag && debits !== Math.abs(flag.difference)) warnings.push(`${a.adjustment}: the entry (${money(debits)}) is not the flag's difference (${money(flag.difference)}); keep it only if the auditor confirmed this amount.`);
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
  const recordedAt = new Date().toISOString();
  const all = [...existing, ...incoming.map((a) => ({ ...a, lines: a.lines.map((l) => ({ ...l, account: String(l.account) })), recordedAt }))];
  fs.writeFileSync(path.join(path.resolve(dir), SIDE_FILES.adjustments), JSON.stringify({ adjustments: all }, null, 2) + "\n");
  return { added: incoming.map((a) => a.adjustment), total: all.length, warnings };
}

export type AdjustedStatements = { runId: string; rows: AdjustedRow[]; applied: string[]; corrections: string[]; outputs: string[] };

/**
 * Applies every unposted proposed adjustment and every accepted statement difference of the run to
 * the run's client-prepared figures, and writes adjusted-statements.md and .xlsx at the engagement
 * folder's top level (the run folder itself is never edited).
 */
export async function applyAdjustments(dirArg: string, runId?: string): Promise<AdjustedStatements> {
  const dir = path.resolve(dirArg);
  const run = await readRun(dir, runId);
  if (run.result.outcome !== "statements-examined") throw new Error(`Run ${run.runId} did not examine the client-prepared statements (${run.result.outcome}); fix its differences and run again first.`);
  const result = run.result;
  const adjustments = readAdjustments(dir).filter((a) => !a.posted);
  const dispositions = readDispositions(dir);
  const accepted: StatementDifference[] = result.statements.differences.filter((d) => dispositions[d.key]?.decision === "accepted");
  const rows = adjustStatements({
    result,
    accountMap: run.preparation.accountMap,
    lines: adjustments.flatMap((a) => a.lines.map((l) => ({ account: String(l.account), amount: lineAmount(l) }))),
    accepted,
  });

  const year = Number(result.settings.yearEnd.slice(0, 4));
  const md = [
    `# ${run.client}: adjusted statements`,
    "",
    `Year ended ${result.settings.yearEnd}, from run ${run.runId}. The client-prepared statements with ${adjustments.length} proposed adjustment(s) and ${accepted.length} accepted presentation correction(s) applied, for the client to review and adopt as its own. Amounts in currency units.`,
    "",
  ];
  for (const statement of [...new Set(rows.map((r) => r.statement))]) {
    md.push(`## ${statement}`, "", `| Caption | Client-prepared | Proposed adjustments | Corrections | Adjusted ${year} | ${year - 1} |`, "|---|---:|---:|---:|---:|---:|");
    for (const r of rows.filter((x) => x.statement === statement)) {
      const b = (s: string) => (r.kind === "total" ? `**${s}**` : s);
      md.push(`| ${b(r.caption)} | ${money(r.clientPrepared)} | ${r.adjustments ? money(r.adjustments) : ""} | ${r.corrections ? money(r.corrections) : ""} | ${b(money(r.adjusted))} | ${money(r.comparative)} |`);
    }
    md.push("");
  }
  md.push("## Proposed adjustments", "");
  if (!adjustments.length) md.push("None.", "");
  for (const a of adjustments) {
    md.push(`**${a.adjustment}** (${a.flag}, run ${a.run}): ${a.description}`, "");
    md.push(...a.lines.map((l) => `- ${lineAmount(l) > 0 ? "Dr" : "Cr"} ${l.account} ${money(Math.abs(lineAmount(l)))}`), "");
  }
  if (accepted.length) md.push("## Presentation corrections", "", ...accepted.map((d) => `- ${d.statement}: ${d.lineItem} corrected by ${money(-d.difference)} (\`${d.key}\`)`), "");

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      rows.map((r) => ({ Statement: r.statement, Caption: r.caption, "Client-prepared": r.clientPrepared, "Proposed adjustments": r.adjustments, Corrections: r.corrections, Adjusted: r.adjusted, [`${year - 1}`]: r.comparative })),
    ),
    "Adjusted statements",
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      adjustments.length
        ? adjustments.flatMap((a) => a.lines.map((l) => ({ Adjustment: a.adjustment, Run: a.run, Flag: a.flag, Account: l.account, Debit: l.debit ?? null, Credit: l.credit ?? null, Description: a.description })))
        : [{ Note: "No proposed adjustments." }],
    ),
    "Proposed adjustments",
  );
  const outputs = ["adjusted-statements.md", "adjusted-statements.xlsx"].map((f) => path.join(dir, f));
  fs.writeFileSync(outputs[0], md.join("\n"));
  fs.writeFileSync(outputs[1], new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer));
  return { runId: run.runId, rows, applied: adjustments.map((a) => a.adjustment), corrections: accepted.map((d) => d.key), outputs };
}
