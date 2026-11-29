import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AnswerKey } from "@/lib/engine/fixtures";
import { readRun, recordRun, scanFolder, writeFixtureFolders } from "./index";

let root: string;
let clean: string;
let messy: string;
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
