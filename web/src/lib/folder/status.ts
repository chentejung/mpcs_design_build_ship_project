// status.html: one page showing where the engagement stands, built from the scan and the latest
// run.json. A view only: it computes nothing new and is safe to rebuild at any time.
import fs from "node:fs";
import path from "node:path";
import type { Difference, JudgementFlag, Rank, RunResult, SourceRef, StatementDifference } from "@/lib/engine";
import { RANK_LABELS, sourceText } from "@/lib/export/workpapers";
import { readAdjustments, readDispositions } from "./adjust";
import { RUNS_DIR, STATUS_PAGE } from "./layout";
import { readRun, runIds, type RunRecord } from "./run";
import { scanFolder, type ScanResult } from "./scan";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? "—" : n < 0 ? `(${Math.abs(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })})` : n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const num = (n: number | null | undefined) => `<td class="num">${money(n)}</td>`;
const badge = (text: string, cls: string) => `<span class="badge ${cls}">${esc(text)}</span>`;
const table = (head: string[], rows: string[]) =>
  rows.length ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>` : `<p class="muted">None.</p>`;
const RANKS: Rank[] = ["above-pm", "between", "clearly-trivial"];
const RANK_CLASS: Record<Rank, string> = { "above-pm": "bad", between: "warn", "clearly-trivial": "trivial" };
const srcList = (s: SourceRef[]) => (s.length ? `<details><summary>Sources (${s.length})</summary><ul>${s.slice(0, 30).map((x) => `<li>${esc(sourceText(x))}</li>`).join("")}</ul></details>` : "");

export async function buildStatusPage(dirArg: string, options: { live?: boolean; now?: Date } = {}): Promise<string> {
  const dir = path.resolve(dirArg);
  let scan: ScanResult | null = null;
  let scanError: string | null = null;
  try {
    scan = await scanFolder(dir);
  } catch (e) {
    scanError = (e as Error).message;
  }
  const ids = runIds(dir);
  const last: RunRecord | null = ids.length ? await readRun(dir) : null;
  const dispositions = readDispositions(dir);
  const adjustments = readAdjustments(dir);
  const narr = last?.narratives ?? {};
  const sections: { id: string; title: string; body: string }[] = [];
  const section = (id: string, title: string, body: string) => sections.push({ id, title, body });
  const link = (rel: string, text: string) => (fs.existsSync(path.join(dir, rel)) ? `<a href="${esc(rel)}">${esc(text)}</a>` : "");

  // Preparation
  let prep = "";
  if (scanError) prep += `<p class="bad">The scan failed: ${esc(scanError)}</p>`;
  if (scan) {
    prep += scan.ready ? `<p>${badge("Ready to run", "ok")}${scan.lastRun?.unchanged ? " Nothing has changed since the last run." : ""}</p>` : `<p>${badge("Not ready", "bad")} A run would be refused until these are fixed:</p>`;
    if (!scan.ready) prep += `<ul>${scan.refusal.map((p) => `<li>${esc(p.message)}</li>`).join("")}</ul>`;
    prep += table(
      ["File", "Path", "Status"],
      scan.slots.map(
        (s) =>
          `<tr><td>${esc(s.label)}</td><td>${esc(s.files.join(", ") || s.path)}</td><td>${
            s.problems.length ? badge(s.problems.some((p) => p.code === "missing-file") ? "missing" : "problems", "bad") + " " + esc(s.problems.map((p) => p.message).join(" ")) : s.files.length ? badge("ok", "ok") : badge("optional, not uploaded", "muted")
          }</td></tr>`,
      ),
    );
    if (scan.unexpectedFiles.length) prep += `<p class="muted">Files not in any template (rename if they are a template file): ${esc(scan.unexpectedFiles.join(", "))}</p>`;
    if (scan.accountMapping.pending.length) {
      prep += `<h3>Account mappings to confirm (${scan.accountMapping.pending.length})</h3>` + table(["Account", "Name", "Trial balance", "Suggestion"], scan.accountMapping.pending.map((p) => `<tr><td>${esc(p.account)}</td><td>${esc(p.name)}</td><td>${esc(p.on)}</td><td>${esc(p.suggestion ? `${p.suggestion.lineItem}${p.suggestion.component ? ` (${p.suggestion.component})` : ""}` : "—")}</td></tr>`));
    }
    if (scan.classification.pending.length) {
      prep += `<h3>Journal lines to classify (${scan.classification.pending.length})</h3>` + table(["Line id", "Entry", "Date", "Description", "Amount", "Other side of the entry"], scan.classification.pending.map((l) => `<tr><td>${esc(l.id)}</td><td>${esc(l.entry)}</td><td>${esc(l.date)}</td><td>${esc(l.description)}</td>${num(l.amount)}<td>${esc(l.otherSide.map((o) => `${o.account} ${o.accountName} ${money(o.amount)}`).join("; "))}</td></tr>`));
    }
    if (scan.classification.deferred.length) prep += `<p class="warn">${scan.classification.deferred.length} line(s) deferred by the auditor stay in Unclassified.</p>`;
  }
  section("preparation", "Preparation", prep);

  if (!last) {
    section("run", "Latest run", `<p class="muted">No run yet. Say “audit start” to run the examination.</p>`);
  } else {
    const r = last.result;
    const runRel = `${RUNS_DIR}/${last.runId}`;
    const outputs = [link(`${runRel}/flags.md`, "flags.md"), link(`${runRel}/workpapers.xlsx`, "workpapers.xlsx"), link(`${runRel}/run.json`, "run.json"), link("adjusted-statements.md", "adjusted-statements.md"), link("adjusted-statements.xlsx", "adjusted-statements.xlsx")].filter(Boolean).join(" · ");
    if (r.outcome === "refused") {
      section("run", `Latest run: ${last.runId}`, `<p>${badge("Refused", "bad")} Preparation was incomplete, so nothing was examined.</p><ul>${r.problems.map((p) => `<li>${esc(p.message)}</li>`).join("")}</ul><p>Outputs: ${outputs}</p>`);
    } else {
      section("run", `Latest run: ${last.runId}`, runSummary(r, outputs));
      section("awaiting", "Awaiting the auditor", awaiting(r, dispositions, narr));
      section("differences", `Differences that must be fixed (${r.differences.length})`, r.differences.length ? r.differences.map((d) => flagBox(d, narr[d.key], dispositions[d.key])).join("") : `<p class="ok">None: every check before the statements agrees to the cent.</p>`);
      section(
        "statements",
        "Client-prepared statements against rebuilt",
        r.statements.examined
          ? r.statements.differences.map((d) => flagBox(d, narr[d.key], dispositions[d.key])).join("") +
              table(
                ["Statement", "Caption", "Presented", "Rebuilt", "Comparative", "Audited prior year"],
                r.statements.rows.map((s) => `<tr${s.kind === "total" ? ' class="total"' : ""}><td>${esc(s.statement)}</td><td>${esc(s.caption)}</td>${num(s.presented)}${num(s.rebuilt)}${num(s.comparative)}${num(s.auditedPriorYear)}</tr>`),
              )
          : `<p class="muted">Not examined. ${esc(r.statements.reason)}</p>`,
      );
      let flagsBody = "";
      for (const rank of RANKS) {
        const fl = r.judgementFlags.filter((f) => f.rank === rank);
        if (fl.length) flagsBody += `<h3>${badge(RANK_LABELS[rank], RANK_CLASS[rank])} ${fl.length} flag(s)</h3>` + fl.map((f) => flagBox(f, narr[f.key], dispositions[f.key])).join("");
      }
      section("flags", `Judgement flags (${r.judgementFlags.length})`, flagsBody || `<p class="ok">None.</p>`);
      section(
        "fluctuations",
        "Fluctuations",
        table(
          ["Statement", "Line item", "Prior year", "Current year", "Change", "Change %", "Needs explanation", "Explanation"],
          r.fluctuations.map((f) => `<tr><td>${esc(f.statement)}</td><td>${esc(f.lineItem)}</td>${num(f.priorYear)}${num(f.currentYear)}${num(f.change)}<td class="num">${f.changePercent == null ? "n/a" : `${f.changePercent}%`}</td><td>${f.needsExplanation ? badge("yes", "warn") : ""}</td><td>${esc(narr[f.key] ?? "")}</td></tr>`),
        ),
      );
      let rf = "";
      for (const x of r.rollforwards) {
        rf += `<h3>${esc(x.title)}</h3>` + table(["Movement", "Rebuilt", "Schedule", "Schedule − rebuilt"], x.rows.map((row) => `<tr><td>${esc(row.label)}</td>${num(row.rebuilt)}${num(row.schedule)}${num(row.schedule == null ? null : Math.round((row.schedule - row.rebuilt) * 100) / 100)}</tr>`));
        rf += `<p class="muted">Audited opening ${money(x.openingAudited)} · rebuilt closing ${money(x.closingRebuilt)} · schedule ${money(x.closingSchedule)} · TB ${money(x.closingTb)}${x.closingListing == null ? "" : ` · aged listing ${money(x.closingListing)}`}</p>`;
      }
      if (r.shallowChecks.length) rf += `<h3>Other line items (shallow)</h3>` + table(["Line item", "Opening", "Movements", "Rebuilt closing", "TB closing", "Difference"], r.shallowChecks.map((s) => `<tr><td>${esc(s.lineItem)}</td>${num(s.opening)}${num(s.movements)}${num(s.rebuiltClosing)}${num(s.tbClosing)}${num(s.difference)}</tr>`));
      section("rollforwards", "Rollforwards and TB checks", rf || `<p class="muted">None.</p>`);
      const pm = r.provisionMatrix;
      if (pm) {
        section(
          "matrix",
          "Provision matrix re-performance",
          table(["Bucket", "Listing gross (re-aged)", "Matrix gross", "Rate", "Re-performed allowance", "Client allowance"], [
            ...pm.buckets.map((b) => `<tr><td>${esc(b.bucket)}</td>${num(b.listingGross)}${num(b.matrixGross)}<td class="num">${b.rate == null ? "—" : `${Math.round(b.rate * 10000) / 100}%`}</td>${num(b.reperformedAllowance)}${num(b.clientAllowance)}</tr>`),
            ...pm.individuallyAssessed.map((i) => `<tr><td>Individually assessed: ${esc(i.customer)}</td>${num(i.listingBalance)}${num(i.gross)}<td></td>${num(i.allowance)}${num(i.allowance)}</tr>`),
            `<tr class="total"><td>Total</td><td></td><td></td><td></td>${num(pm.reperformedTotal)}${num(pm.clientTotal)}</tr>`,
            `<tr><td>Loss allowance per ledger</td><td></td><td></td><td></td><td></td>${num(pm.ledgerAllowance)}</tr>`,
          ]),
        );
      }
      section("coverage", "Coverage", table(["Statement", "Line item", "Cycle", "Depth"], r.coverage.map((c) => `<tr><td>${esc(c.statement)}</td><td>${esc(c.lineItem)}</td><td>${esc(c.cycle)}</td><td>${badge(c.depth, c.depth === "deep" ? "ok" : c.depth === "shallow" ? "warn" : "bad")}</td></tr>`)) + (r.notes.length ? `<ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""));
    }
  }

  section(
    "adjustments",
    "Adjustments and decisions",
    `<h3>Proposed adjustments</h3>` +
      table(["Adjustment", "Account", "Debit", "Credit", "Description", "Flag", "Posted"], adjustments.flatMap((a) => a.lines.map((l) => `<tr><td>${esc(a.adjustment)}</td><td>${esc(l.account)}</td>${num(l.debit ?? null)}${num(l.credit ?? null)}<td>${esc(a.description)}</td><td class="muted">${esc(a.flag)}</td><td>${a.posted ? "yes" : ""}</td></tr>`))) +
      `<h3>Decisions on flags</h3>` +
      table(["Flag", "Decision", "Reason", "Adjustment", "Run"], Object.entries(dispositions).map(([k, d]) => `<tr><td>${esc(k)}</td><td>${esc(d.decision)}</td><td>${esc(d.reason ?? "")}</td><td>${esc(d.adjustment ?? "")}</td><td>${esc(d.run ?? "")}</td></tr>`)),
  );

  const history = await Promise.all(ids.slice().reverse().map((id) => readRun(dir, id)));
  section(
    "history",
    "Run history",
    table(
      ["Run", "Outcome", "Differences", "Statement differences", "Judgement flags"],
      history.map((h) => {
        const r = h.result;
        const out = r.outcome === "refused" ? badge("refused", "bad") : r.outcome === "stopped" ? badge("stopped", "bad") : badge("statements examined", "ok");
        const counts = r.outcome === "refused" ? "<td></td><td></td><td></td>" : `${num(r.differences.length)}${num(r.statements.differences.length)}${num(r.judgementFlags.length)}`;
        return `<tr><td>${link(`${RUNS_DIR}/${h.runId}/flags.md`, h.runId) || esc(h.runId)}</td><td>${out}</td>${counts}</tr>`;
      }),
    ),
  );

  const client = scan?.client ?? last?.client ?? path.basename(dir);
  const s = scan?.settings ?? last?.settings ?? null;
  const framework = scan?.framework ?? last?.framework ?? "";
  const now = (options.now ?? new Date()).toISOString().replace("T", " ").slice(0, 16);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(client)} — engagement status</title>${options.live ? `\n<meta http-equiv="refresh" content="10">` : ""}
<style>${CSS}</style></head>
<body>
<header><h1>${esc(client)}</h1>
${options.live ? `<div class="warn"><b>Live:</b> this page reloads every 10 seconds while the examination runs.</div>` : ""}<div class="muted">${s ? `Year ended ${esc(s.yearEnd)} · ${esc(framework)} · presentation unit ${s.presentationUnit === 1000 ? "thousands" : "whole currency units"} · performance materiality ${money(s.performanceMateriality)} · clearly trivial ${money(s.clearlyTrivial)} · fluctuations above ${s.fluctuationPercent}% and ${money(s.fluctuationAmount)}` : "Settings not readable"} · page generated ${esc(now)} UTC</div></header>
<nav>${sections.map((x) => `<a href="#${x.id}">${esc(x.title.replace(/[:(].*/, "").trim())}</a>`).join("")}</nav>
<main>
${sections.map((x) => `<section id="${x.id}"><h2>${esc(x.title)}</h2>${x.body}</section>`).join("\n")}
<p class="muted">Every figure on this page comes from the engine's run.json; the page computes nothing. Refresh it with the CLI's <code>status</code> command or by saying “audit status”.</p>
</main></body></html>
`;
}

function runSummary(r: RunResult, outputs: string) {
  const outcome =
    r.outcome === "stopped"
      ? `${badge("Stopped by the stop rule", "bad")} ${r.differences.length} difference(s) before the statements, so the client-prepared statements were not examined.`
      : `${badge("Statements examined", "ok")} Nothing differs before the statements; ${r.statements.differences.length} statement difference(s).`;
  const count = (k: Rank) => r.judgementFlags.filter((f) => f.rank === k).length;
  return (
    `<p>${outcome}</p>` +
    table(
      ["Differences", "Statement differences", ...RANKS.map((k) => RANK_LABELS[k]), "Fluctuations needing explanation"],
      [`<tr>${num(r.differences.length)}${num(r.statements.differences.length)}${RANKS.map((k) => num(count(k))).join("")}${num(r.fluctuations.filter((f) => f.needsExplanation).length)}</tr>`],
    ) +
    `<p>Outputs: ${outputs}</p>`
  );
}

function awaiting(r: RunResult, dispositions: Record<string, { decision: string }>, narr: Record<string, string>) {
  const open = [...r.differences, ...r.statements.differences, ...r.judgementFlags.filter((f) => f.rank !== "clearly-trivial")].filter((f) => !dispositions[f.key]);
  const fluct = r.fluctuations.filter((f) => f.needsExplanation && !narr[f.key] && !dispositions[f.key]);
  let body = "";
  if (open.length) body += `<h3>Flags without a decision (${open.length})</h3><ul>${open.map((f) => `<li><a href="#${esc(f.key)}">${esc(f.lineItem ?? "Journals")}: ${esc(f.kind)}</a> (${money(f.difference)})</li>`).join("")}</ul>`;
  if (fluct.length) body += `<h3>Fluctuations needing explanation (${fluct.length})</h3><ul>${fluct.map((f) => `<li>${esc(f.lineItem)}: ${money(f.change)}${f.changePercent == null ? "" : ` (${f.changePercent}%)`}</li>`).join("")}</ul>`;
  return body || `<p class="ok">Nothing is waiting for you.</p>`;
}

function flagBox(f: Difference | JudgementFlag | StatementDifference, narrative: string | undefined, d: { decision: string; reason?: string; adjustment?: string } | undefined) {
  const cls = "rank" in f ? RANK_CLASS[f.rank] : "bad";
  const title = "statement" in f ? `${f.statement}: ${f.lineItem}` : `${f.lineItem ?? "Journals"}${f.movement ? ` — ${f.movement}` : ""}`;
  const cands = "candidates" in f && f.candidates.length ? `<details${narrative ? "" : " open"}><summary>Explanations tested</summary><ul>${f.candidates.map((c) => `<li>${c.matched ? "✓ " : ""}<b>${esc(c.test)}</b>${c.amount != null ? ` (${money(c.amount)})` : ""}: ${esc(c.note)}${c.entries?.length ? ` — ${esc(c.entries.join(", "))}` : ""}</li>`).join("")}</ul></details>` : "";
  return `<div class="flag ${cls}" id="${esc(f.key)}">
<div class="flag-head"><b>${esc(title)}</b> <span class="muted">${esc(f.kind)}</span>${"restsOnUnclassified" in f && f.restsOnUnclassified ? " " + badge("rests on Unclassified lines", "warn") : ""}${d ? " " + badge(`${d.decision}${d.adjustment ? ` (${d.adjustment})` : ""}`, d.decision === "accepted" ? "ok" : "muted") : ""}</div>
<p>${esc(f.description)}</p>
<table class="mini"><tr><th>Expected</th><th>Actual</th><th>Difference</th></tr><tr>${num(f.expected)}${num(f.actual)}<td class="num ${cls}">${money(f.difference)}</td></tr></table>
${narrative ? `<p><b>Explanation:</b> ${esc(narrative)}</p>` : ""}${cands}${d?.reason ? `<p class="muted">Decision reason: ${esc(d.reason)}</p>` : ""}${srcList(f.sources)}
</div>`;
}

/** Writes status.html into the engagement folder and returns its path. */
export async function writeStatusPage(dir: string, options: { live?: boolean } = {}): Promise<string> {
  const file = path.join(path.resolve(dir), STATUS_PAGE);
  fs.writeFileSync(file, await buildStatusPage(dir, options));
  return file;
}

const CSS = `
:root { --fg:#1f2328; --muted:#656d76; --bg:#ffffff; --panel:#f6f8fa; --line:#d0d7de; --ok:#1a7f37; --warn:#9a6700; --bad:#cf222e; --trivial:#656d76; }
@media (prefers-color-scheme: dark) { :root { --fg:#e6edf3; --muted:#9198a1; --bg:#0d1117; --panel:#161b22; --line:#30363d; --ok:#3fb950; --warn:#d29922; --bad:#f85149; --trivial:#9198a1; } }
* { box-sizing: border-box; }
body { margin:0; font:14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color:var(--fg); background:var(--bg); }
header { padding:20px 32px; border-bottom:1px solid var(--line); background:var(--panel); }
header h1 { margin:0 0 4px; font-size:20px; }
nav { padding:8px 32px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--bg); z-index:1; }
nav a { margin-right:16px; color:var(--fg); text-decoration:none; font-size:13px; }
main { padding:8px 32px 48px; max-width:1280px; }
h2 { margin:28px 0 8px; font-size:17px; border-bottom:1px solid var(--line); padding-bottom:4px; }
h3 { margin:18px 0 6px; font-size:14px; }
table { border-collapse:collapse; margin:6px 0 10px; width:100%; }
th, td { border:1px solid var(--line); padding:4px 8px; text-align:left; vertical-align:top; }
th { background:var(--panel); font-weight:600; font-size:12px; }
td.num { text-align:right; font-variant-numeric: tabular-nums; white-space:nowrap; }
tr.total td { font-weight:600; }
table.mini { width:auto; }
.muted { color:var(--muted); }
.ok { color:var(--ok); } .warn { color:var(--warn); } .bad { color:var(--bad); } .trivial { color:var(--trivial); }
td.ok, td.warn, td.bad, td.trivial { font-weight:600; }
.badge { display:inline-block; padding:0 8px; border-radius:10px; border:1px solid currentColor; font-size:12px; white-space:nowrap; }
.badge.ok { color:var(--ok); } .badge.warn { color:var(--warn); } .badge.bad { color:var(--bad); } .badge.muted, .badge.trivial { color:var(--muted); }
.flag { border:1px solid var(--line); border-left:4px solid var(--line); border-radius:6px; padding:8px 12px; margin:8px 0; background:var(--panel); }
.flag.bad { border-left-color:var(--bad); } .flag.warn { border-left-color:var(--warn); } .flag.trivial { border-left-color:var(--trivial); }
.flag p { margin:6px 0; }
details { margin:4px 0; } summary { cursor:pointer; color:var(--muted); }
`;
