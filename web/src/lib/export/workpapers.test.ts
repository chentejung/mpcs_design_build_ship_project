import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildFixture } from "@/lib/engine/fixtures";
import { examineEngagement, type RunResult } from "@/lib/engine";
import { buildWorkpapers } from "./workpapers";

async function cleanRun(): Promise<RunResult> {
  const f = await buildFixture("clean");
  const r = await examineEngagement({ files: f.files, settings: f.settings, prior: f.prior, columnMaps: f.columnMaps, accountMap: f.accountMap, classifications: f.classifications });
  if (r.outcome === "refused") throw new Error("refused");
  return r;
}

const meta = { client: "Harbour Trading Ltd", reportingYear: 2026, runNumber: 1, startedAt: "2026-11-28T10:00:00Z", startedBy: "Erin" };

describe("buildWorkpapers", () => {
  it("writes one sheet per section of the results", async () => {
    const wb = XLSX.read(buildWorkpapers(await cleanRun(), meta), { type: "array" });

    expect(wb.SheetNames).toEqual(["Summary", "Differences", "Judgement flags", "Fluctuations", "Rollforwards", "Lead schedules", "Statements", "Coverage"]);
  });

  it("lists the statement difference with its expected, actual and difference amounts", async () => {
    const wb = XLSX.read(buildWorkpapers(await cleanRun(), meta), { type: "array" });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets["Statements"]);

    expect(rows.filter((r) => r["Difference"] !== undefined && r["Difference"] !== 0).map((r) => [r["Caption"], r["Difference"]])).toContainEqual(["Revenue", -18000]);
  });

  it("states the outcome and the run on the summary", async () => {
    const wb = XLSX.read(buildWorkpapers(await cleanRun(), meta), { type: "array" });
    const text = XLSX.utils.sheet_to_csv(wb.Sheets["Summary"]);

    expect(text).toContain("Statements examined");
    expect(text).toContain("Harbour Trading Ltd");
  });
});
