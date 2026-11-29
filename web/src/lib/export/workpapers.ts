import * as XLSX from "xlsx";
import type { RunResult, SourceRef } from "@/lib/engine";

export type WorkpaperMeta = { client: string; reportingYear: number; runNumber: number; startedAt: string; startedBy: string };

export const RANK_LABELS = { "above-pm": "Above performance materiality", between: "Between the thresholds", "clearly-trivial": "Clearly trivial" } as const;

export function sourceText(s: SourceRef) {
  return [s.file ?? s.slot, s.sheet, s.row ? `row ${s.row}` : null, s.entry, s.caption].filter(Boolean).join(" · ");
}

const sheet = (rows: Record<string, unknown>[], empty: string) => XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: empty }]);

/** The run's workpapers as an Excel workbook: one sheet per results section. */
export function buildWorkpapers(r: RunResult, meta: WorkpaperMeta): Uint8Array {
  const wb = XLSX.utils.book_new();
  const outcome = r.outcome === "stopped" ? `Stopped: ${r.differences.length} difference(s) must be fixed` : "Statements examined";

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Client", meta.client],
      ["Reporting year", `FY${meta.reportingYear}`],
      ["Run", meta.runNumber],
      ["Started", meta.startedAt],
      ["Started by", meta.startedBy],
      ["Outcome", outcome],
      ["Period", `${r.settings.periodStart} to ${r.settings.yearEnd}`],
      ["Performance materiality", r.settings.performanceMateriality],
      ["Clearly trivial threshold", r.settings.clearlyTrivial],
      ["Fluctuation thresholds", `${r.settings.fluctuationPercent}% and ${r.settings.fluctuationAmount}`],
      ["Presentation unit", r.settings.presentationUnit === 1000 ? "Thousands" : "Whole currency units"],
      ["Differences (stop rule)", r.differences.length],
      ["Judgement flags", r.judgementFlags.length],
      ["Statement differences", r.statements.differences.length],
      ...r.notes.map((n) => ["Note", n]),
    ]),
    "Summary",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.differences.map((d) => ({
        "Line item": d.lineItem ?? "",
        Movement: d.movement ?? "",
        Description: d.description,
        Expected: d.expected,
        Actual: d.actual,
        Difference: d.difference,
        "Rests on unclassified lines": d.restsOnUnclassified ? "Yes" : "",
        Sources: d.sources.map(sourceText).join("; "),
      })),
      "No differences: every check before the statements agrees exactly.",
    ),
    "Differences",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.judgementFlags.map((f) => ({
        Rank: RANK_LABELS[f.rank],
        "Line item": f.lineItem ?? "",
        Description: f.description,
        Expected: f.expected,
        Actual: f.actual,
        Difference: f.difference,
        Sources: f.sources.map(sourceText).join("; "),
      })),
      "No judgement flags.",
    ),
    "Judgement flags",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.fluctuations.map((f) => ({
        Statement: f.statement,
        "Line item": f.lineItem,
        "Prior year": f.priorYear,
        "Current year": f.currentYear,
        Change: f.change,
        "Change %": f.changePercent === null ? "n/a" : Math.round(f.changePercent * 10) / 10,
        "Needs explanation": f.needsExplanation ? "Yes" : "",
      })),
      "No fluctuations.",
    ),
    "Fluctuations",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.rollforwards.flatMap((rf) => [
        ...rf.rows.map((row) => ({ Rollforward: rf.title, Row: row.label, Rebuilt: row.rebuilt, Schedule: row.schedule ?? "" })),
        { Rollforward: rf.title, Row: "Closing per trial balance", Rebuilt: rf.closingTb, Schedule: "" },
        ...(rf.closingListing === null ? [] : [{ Rollforward: rf.title, Row: "Closing per aged listing", Rebuilt: rf.closingListing, Schedule: "" }]),
      ]),
      "No rollforwards.",
    ),
    "Rollforwards",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.leadSchedules.flatMap((ls) =>
        ls.accounts.map((a) => ({
          "Line item": ls.lineItem,
          Account: a.account,
          Name: a.name,
          Component: a.component ?? "",
          "Prior year": a.priorYear,
          "Current year": a.currentYear,
          Change: a.change,
        })),
      ),
      "No lead schedules.",
    ),
    "Lead schedules",
  );

  const statementDiff = new Map(r.statements.differences.map((d) => [`${d.statement}|${d.lineItem}|${d.check}`, d]));
  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      r.statements.examined
        ? [
            ...r.statements.rows.map((row) => {
              const face = statementDiff.get(`${row.statement}|${row.caption}|face`) ?? statementDiff.get(`${row.statement}|${row.caption}|casting`);
              return {
                Statement: row.statement,
                Caption: row.caption,
                Presented: row.presented ?? "",
                Rebuilt: row.rebuilt ?? "",
                Difference: face ? face.difference : 0,
                Comparative: row.comparative ?? "",
                "Audited prior year": row.auditedPriorYear ?? "",
              };
            }),
            ...r.statements.differences
              .filter((d) => d.check === "cross-statement" || d.check === "comparative")
              .map((d) => ({ Statement: d.statement, Caption: d.lineItem, Presented: d.actual, Rebuilt: d.expected, Difference: d.difference, Comparative: "", "Audited prior year": d.description })),
          ]
        : [],
      `Not examined: ${r.statements.reason ?? "the run stopped"}.`,
    ),
    "Statements",
  );

  XLSX.utils.book_append_sheet(
    wb,
    sheet(r.coverage.map((c) => ({ Statement: c.statement, "Line item": c.lineItem, Cycle: c.cycle, Depth: c.depth })), "No coverage."),
    "Coverage",
  );

  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}
