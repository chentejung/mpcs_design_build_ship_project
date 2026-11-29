import { beforeAll, describe, expect, it } from "vitest";
import { buildFixture, type Fixture } from "@/lib/engine/fixtures";
import { serviceClient, world } from "@/test-support/db";
import { saveAccountMap, saveClassifications, saveColumnMaps, uploadFiles } from "./workspace";
import { startRun } from "./startRun";

type World = Awaited<ReturnType<typeof world>>;

/** Uploads a fixture's files and confirms its preparation, as a preparer would through the pages. */
async function prepare(w: World, f: Fixture, who = w.erin) {
  for (const [slot, value] of Object.entries(f.files)) {
    if (value) await uploadFiles(who.client, w.harbour2026, slot, Array.isArray(value) ? value : [value]);
  }
  await saveColumnMaps(who.client, w.harbour, f.columnMaps, "manual");
  await saveAccountMap(who.client, w.harbour, f.accountMap, "manual");
  await saveClassifications(who.client, w.harbour2026, f.classifications);
}

/** Last year completed on the platform, publishing the fixture's audited position. */
async function completeLastYear(w: World, f: Fixture) {
  const { error } = await serviceClient()
    .from("engagements")
    .update({ status: "completed", completed_at: new Date().toISOString(), closing: f.prior })
    .eq("id", w.harbour2025);
  if (error) throw error;
}

const deps = (who: { client: World["erin"]["client"] }) => ({ db: who.client, admin: serviceClient() });

describe("starting a run on the server", () => {
  let clean: Fixture;
  beforeAll(async () => {
    clean = await buildFixture("clean");
  });

  it("examines a prepared engagement and records a permanent run the team can read", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);

    const started = await startRun(w.harbour2026, deps(w.erin));
    const { data } = await w.alice.client.from("runs").select("number, outcome, started_by, result").eq("id", started.runId!).single();

    expect(started.outcome).toBe("statements-examined");
    expect(data!.number).toBe(1);
    expect(data!.started_by).toBe(w.erin.id);
    expect(data!.result.statements.differences.map((d: { kind: string; lineItem: string; difference: number }) => [d.kind, d.lineItem, d.difference])).toEqual([
      ["statement-amount", "Revenue", -18000],
    ]);
  });

  it("refuses to run while last year's opening balances are pending, and records why", async () => {
    const w = await world();
    await prepare(w, clean);

    const started = await startRun(w.harbour2026, deps(w.erin));
    const { data } = await w.erin.client.from("runs").select("outcome, result").eq("id", started.runId!).single();

    expect(started.outcome).toBe("refused");
    expect(data!.result.problems.map((p: { code: string }) => p.code)).toContain("opening-balances-pending");
  });

  it("builds opening balances from last year's audited files in the client's first year", async () => {
    const w = await world();
    await prepare(w, clean);
    await uploadFiles(w.erin.client, w.harbour2026, "priorYearTb", [clean.priorFiles.priorYearTb]);
    await uploadFiles(w.erin.client, w.harbour2026, "priorYearStatements", [clean.priorFiles.priorYearStatements]);

    const started = await startRun(w.harbour2026, deps(w.erin));

    expect(started.outcome).toBe("statements-examined");
  });

  it("doesn't let someone off the team start a run", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);

    await expect(startRun(w.harbour2026, deps(w.dan))).rejects.toThrow(/preparers/);
  });

  it("uses the newest version of each file", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);
    const messy = await buildFixture("messy");
    await uploadFiles(w.erin.client, w.harbour2026, "agedListing", [messy.files.agedListing!]);

    const started = await startRun(w.harbour2026, deps(w.erin));

    expect(started.outcome).toBe("stopped");
  });
});
