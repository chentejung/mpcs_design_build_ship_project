import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AnswerKey } from "@/lib/engine/fixtures";
import { addAdjustments, applyAdjustments, checkAgainstAnswerKey, examineFolder, readRun, recordRun, scanFolder, writeFixtureFolders, writeStatusPage } from "./index";

let root: string;
let clean: string;
let messy: string;
let all: string[];
const keyOf = (folder: string): AnswerKey => JSON.parse(fs.readFileSync(`${folder}.answer-key.json`, "utf8"));
const shape = (f: { kind: string; lineItem: string | null; movement: string | null; difference: number }) => ({ kind: f.kind, lineItem: f.lineItem, movement: f.movement, difference: f.difference });

/** A fresh copy of a fixture folder, so a test can change its files. */
function copyOf(folder: string): string {
  const to = fs.mkdtempSync(path.join(root, "copy-"));
  const dest = path.join(to, path.basename(folder));
  fs.cpSync(folder, dest, { recursive: true });
  return dest;
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-folder-"));
  const written = await writeFixtureFolders(root);
  clean = written.find((w) => w.variant === "clean")!.folder;
  messy = written.find((w) => w.variant === "messy")!.folder;
  all = written.map((w) => w.folder);
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("recordRun on the fixture folders", () => {
  it("examines the clean client's statements and finds exactly the -18,000 Revenue statement difference", async () => {
    const { record } = await recordRun(copyOf(clean));

    expect(record.result.outcome).toBe("statements-examined");
    if (record.result.outcome !== "statements-examined") return;
    expect(record.result.differences).toEqual([]);
    expect(record.result.statements.differences.map((d) => [d.kind, d.statement, d.lineItem, d.difference])).toEqual(
      keyOf(clean).statementDifferences.map((d) => [d.kind, d.statement, d.lineItem, d.difference]),
    );
    expect(record.result.statements.differences[0].difference).toBe(-18000);
  });

  it("stops the messy client with exactly the answer key's differences", async () => {
    const { record } = await recordRun(copyOf(messy));

    expect(record.result.outcome).toBe("stopped");
    if (record.result.outcome !== "stopped") return;
    const key = keyOf(messy);
    expect(record.result.differences.map(shape)).toEqual(expect.arrayContaining(key.differences.map(shape)));
    expect(record.result.differences).toHaveLength(key.differences.length);
    expect(record.result.judgementFlags.map(shape)).toEqual(expect.arrayContaining(key.judgementFlags.map(shape)));
  });

  it("writes run.json, flags.md and workpapers.xlsx into a new run folder", async () => {
    const folder = copyOf(clean);
    const { runDir } = await recordRun(folder);

    expect(fs.readdirSync(runDir).sort()).toEqual(["flags.md", "run.json", "workpapers.xlsx"]);
    expect(path.dirname(runDir)).toBe(path.join(folder, "runs"));
    const flags = fs.readFileSync(path.join(runDir, "flags.md"), "utf8");
    expect(flags).toContain("Outcome: statements examined");
    expect(flags).toContain("-18,000");
  });

  it("refuses a run whose prior-year trial balance is missing, naming the file", async () => {
    const folder = copyOf(clean);
    fs.rmSync(path.join(folder, "shared/prior-year-tb.xlsx"));

    const { record, runDir } = await recordRun(folder);

    expect(record.result.outcome).toBe("refused");
    if (record.result.outcome !== "refused") return;
    expect(record.result.problems).toContainEqual(expect.objectContaining({ code: "missing-file", message: expect.stringContaining("shared/prior-year-tb.xlsx") }));
    expect(fs.readdirSync(runDir).sort()).toEqual(["flags.md", "run.json"]);
  });

  it("keeps a run permanent: a second run gets its own folder and the first is unchanged", async () => {
    const folder = copyOf(clean);
    const first = await recordRun(folder);
    const before = fs.readFileSync(path.join(first.runDir, "run.json"), "utf8");

    const second = await recordRun(folder);

    expect(second.runDir).not.toBe(first.runDir);
    expect(fs.readFileSync(path.join(first.runDir, "run.json"), "utf8")).toBe(before);
    expect((await readRun(folder)).runId).toBe(second.record.runId);
  });
});

describe("classifications from confirmations.json", () => {
  it("lists a line no rule places as pending until confirmations.json says what to do with it", async () => {
    const folder = copyOf(messy);
    fs.rmSync(path.join(folder, "revenue/trade-receivables/confirmations.json"));
    const deferred = keyOf(messy).deferredLines[0];

    const scan = await scanFolder(folder);
    const { record } = await recordRun(folder);

    expect(scan.classification.pending.map((l) => l.id)).toEqual([deferred.id]);
    expect(scan.ready).toBe(false);
    expect(record.result.outcome).toBe("refused");
  });

  it("shows a deferred line as Unclassified in the run and in flags.md", async () => {
    const folder = copyOf(messy);
    const deferred = keyOf(messy).deferredLines[0];
    const confirmations = JSON.parse(fs.readFileSync(path.join(folder, "revenue/trade-receivables/confirmations.json"), "utf8"));
    expect(confirmations.lines[deferred.id].category).toBe("deferred");

    const scan = await scanFolder(folder);
    const { record, runDir } = await recordRun(folder);

    expect(scan.classification.pending).toEqual([]);
    expect(scan.classification.deferred.map((l) => l.id)).toEqual([deferred.id]);
    if (record.result.outcome === "refused") throw new Error("refused");
    expect(record.result.classifications).toContainEqual(expect.objectContaining({ id: deferred.id, category: "unclassified", by: "deferred" }));
    expect(record.result.judgementFlags.map((f) => f.kind)).toContain("unclassified-lines");
    expect(fs.readFileSync(path.join(runDir, "flags.md"), "utf8")).toContain("Unclassified");
  });
});

describe("narratives from the agents", () => {
  it("puts each narrative under its flag in flags.md and keeps them in run.json", async () => {
    const folder = copyOf(messy);
    const preview = await examineFolder(folder);
    if (preview.result.outcome === "refused") throw new Error("refused");
    const key = preview.result.differences[0].key;

    const { record, runDir } = await recordRun(folder, { narratives: { [key]: "The opening balance was typed with two digits transposed.", "review|Provision matrix rates": "Rates rise with age; assessed, reasonable." } });

    expect(record.narratives[key]).toContain("transposed");
    const flags = fs.readFileSync(path.join(runDir, "flags.md"), "utf8");
    expect(flags).toContain("**Explanation:** The opening balance was typed with two digits transposed.");
    expect(flags).toContain("**Provision matrix rates**: Rates rise with age");
  });

  it("refuses to record a narrative for a key the run does not have, writing nothing", async () => {
    const folder = copyOf(clean);

    await expect(recordRun(folder, { narratives: { "no-such-flag|": "text" } })).rejects.toThrow("no-such-flag|");
    expect(fs.existsSync(path.join(folder, "runs"))).toBe(false);
  });
});

describe("scanFolder", () => {
  it("reports a ready folder with nothing pending", async () => {
    const scan = await scanFolder(clean);

    expect(scan.ready).toBe(true);
    expect(scan.missing).toEqual([]);
    expect(scan.accountMapping.pending).toEqual([]);
    expect(scan.classification).toMatchObject({ status: "listed", pending: [] });
  });

  it("proposes a mapping for an account the auditor has not confirmed, and is not ready", async () => {
    const folder = copyOf(clean);
    const file = path.join(folder, "shared/account-map.json");
    const map = JSON.parse(fs.readFileSync(file, "utf8"));
    delete map.accounts["1150"];
    fs.writeFileSync(file, JSON.stringify(map));

    const scan = await scanFolder(folder);

    expect(scan.accountMapping.pending).toEqual([
      expect.objectContaining({ account: "1150", on: "both", suggestion: expect.objectContaining({ lineItem: "Trade receivables", component: "loss-allowance" }) }),
    ]);
    expect(scan.ready).toBe(false);
    expect(scan.refusal.map((p) => p.message).join(" ")).toContain("1150");
  });

  it("names a missing file and proposes column mappings for headers that do not fit", async () => {
    const folder = copyOf(messy);
    fs.rmSync(path.join(folder, "revenue/trade-receivables/aged-listing.xlsx"));
    fs.rmSync(path.join(folder, "shared/column-map.json"));

    const scan = await scanFolder(folder);

    expect(scan.missing).toEqual(["revenue/trade-receivables/aged-listing.xlsx"]);
    expect(scan.columnProposals).toEqual([
      expect.objectContaining({ slot: "journals", columnMapFile: "shared/column-map.json", key: "journals", proposed: { "Entry number": "Doc No.", Description: "Narrative", Debit: "Dr", Credit: "Cr" } }),
    ]);
  });
});

describe("checkAgainstAnswerKey", () => {
  it("matches every fixture run (Harbour, Bayside, Meridian, Northwind) to its answer key", async () => {
    expect(all.map((f) => path.basename(f))).toEqual(["harbour-trading-clean", "bayside-co-messy", "meridian-group", "northwind-foods-first-year"]);
    for (const folder of all) {
      const { record } = await recordRun(copyOf(folder));
      expect(checkAgainstAnswerKey(record, keyOf(folder)).ok).toBe(true);
    }
  });

  it("reports what is missing when a run does not match", async () => {
    const { record } = await recordRun(copyOf(clean));

    const report = checkAgainstAnswerKey(record, keyOf(messy));

    expect(report.ok).toBe(false);
    expect(report.outcome).toEqual({ expected: "stopped", actual: "statements-examined" });
    expect(report.sections[0].missing).toHaveLength(keyOf(messy).differences.length);
  });
});

describe("proposed adjustments and adjusted statements", () => {
  it("applies a confirmed entry and an accepted presentation correction to the run's statement figures", async () => {
    const folder = copyOf(clean);
    const { record } = await recordRun(folder);
    if (record.result.outcome !== "statements-examined") throw new Error("not examined");
    const revenueDiff = record.result.statements.differences[0];
    fs.writeFileSync(path.join(folder, "dispositions.json"), JSON.stringify({ [revenueDiff.key]: { decision: "accepted", reason: "Digits transposed", run: record.runId } }));
    const row = (caption: string) => record.result.outcome === "statements-examined" && record.result.statements.rows.find((r) => r.caption === caption && r.statement !== "Statement of cash flows")!;

    const { warnings } = await addAdjustments(folder, [
      { adjustment: "ADJ-1", run: record.runId, flag: revenueDiff.key, description: "Invoice omitted", lines: [{ account: "1100", debit: 1000 }, { account: "4000", credit: 1000 }] },
    ]);
    const adjusted = await applyAdjustments(folder);
    const get = (statement: string, caption: string) => adjusted.rows.find((r) => r.statement === statement && r.caption === caption)!;

    expect(warnings).toHaveLength(1);
    expect(get("Statement of profit or loss", "Revenue").adjusted).toBe((row("Revenue") as { rebuilt: number }).rebuilt + 1000);
    expect(get("Statement of financial position", "Trade and other receivables").adjustments).toBe(1000);
    expect(get("Statement of financial position", "Total assets").adjustments).toBe(1000);
    expect(get("Statement of profit or loss", "Profit for the year").adjustments).toBe(1000);
    expect(get("Statement of financial position", "Retained earnings").adjustments).toBe(1000);
    expect(fs.readFileSync(path.join(folder, "adjusted-statements.md"), "utf8")).toContain("ADJ-1");
    expect(fs.readdirSync(path.join(folder, "runs", record.runId)).sort()).toEqual(["flags.md", "run.json", "workpapers.xlsx"]);
  });

  it("refuses an entry that does not balance or names a flag the run does not have", async () => {
    const folder = copyOf(clean);
    const { record } = await recordRun(folder);

    await expect(
      addAdjustments(folder, [{ adjustment: "ADJ-1", run: record.runId, flag: "nope", description: "x", lines: [{ account: "1100", debit: 100 }, { account: "4000", credit: 90 }] }]),
    ).rejects.toThrow(/does not balance[\s\S]*|has no flag/);
    expect(fs.existsSync(path.join(folder, "adjustments.json"))).toBe(false);
  });

  it("refuses adjusted statements for a stopped run", async () => {
    const folder = copyOf(messy);
    await recordRun(folder);

    await expect(applyAdjustments(folder)).rejects.toThrow("did not examine the client-prepared statements");
  });
});

describe("writeStatusPage", () => {
  it("shows the latest run's outcome and its statement difference", async () => {
    const folder = copyOf(clean);
    const { record } = await recordRun(folder);

    const html = fs.readFileSync(await writeStatusPage(folder), "utf8");

    expect(html).toContain(`Latest run: ${record.runId}`);
    expect(html).toContain("Statements examined");
    expect(html).toContain("(18,000)");
    expect(html).not.toContain('http-equiv="refresh"');
  });

  it("before any run, shows what preparation still needs and reloads itself in live mode", async () => {
    const folder = copyOf(messy);
    fs.rmSync(path.join(folder, "revenue/trade-receivables/confirmations.json"));

    const html = fs.readFileSync(await writeStatusPage(folder, { live: true }), "utf8");

    expect(html).toContain("No run yet");
    expect(html).toContain("Journal lines to classify (1)");
    expect(html).toContain('http-equiv="refresh"');
  });
});
