import { beforeAll, describe, expect, it } from "vitest";
import { buildFixture, type Fixture } from "@/lib/engine/fixtures";
import { auditor, serviceClient, world } from "@/test-support/db";
import { confirmStep, latestFileVersions, saveAccountMap, saveClassifications, saveColumnMaps, saveCycleChoice, uploadFiles } from "./workspace";
import { getPreparation } from "./preparation";
import { startRun } from "./startRun";
import { confirmPreparationStep } from "./confirm";

type World = Awaited<ReturnType<typeof world>>;

/** Uploads a fixture's files and saves its mappings, as a preparer would through the pages (without confirming any step). */
async function prepare(w: World, f: Fixture, who = w.erin) {
  for (const [slot, value] of Object.entries(f.files)) {
    if (value) await uploadFiles(who.client, w.harbour2026, slot, Array.isArray(value) ? value : [value]);
  }
  await saveColumnMaps(who.client, w.harbour, f.columnMaps, "manual");
  await saveAccountMap(who.client, w.harbour, f.accountMap, "manual");
  await saveClassifications(who.client, w.harbour2026, f.classifications);
  await saveCycleChoice(who.client, w.harbour2026, ["Revenue cycle"]);
}

async function completeLastYear(w: World, f: Fixture) {
  const { error } = await serviceClient().from("engagements").update({ status: "completed", completed_at: new Date().toISOString(), closing: f.prior }).eq("id", w.harbour2025);
  if (error) throw error;
}

const harbour2026 = (w: World) => ({ id: w.harbour2026, client_id: w.harbour, period_start: "2026-01-01", year_end: "2026-12-31" });
const statuses = async (w: World, who = w.erin) => {
  const p = await getPreparation(who.client, harbour2026(w));
  return { files: p.files.status, columns: p.columns.status, accounts: p.accounts.status, classification: p.classification.status, ready: p.ready, basis: p.basis };
};

describe("confirming preparation steps", () => {
  let clean: Fixture;
  beforeAll(async () => {
    clean = await buildFixture("clean");
  });

  it("keeps every step at 'needs review' after upload until a preparer confirms it, stamping who and when", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);

    const before = await statuses(w);
    expect(before).toMatchObject({ files: "done", columns: "review", accounts: "locked", classification: "locked", ready: false });

    // Even a forged confirmer and time are replaced by the database.
    const { error } = await w.erin.client
      .from("step_confirmations")
      .insert({ engagement_id: w.harbour2026, step: "columns", basis: before.basis, confirmed_by: w.alice.id, confirmed_at: "2000-01-01T00:00:00Z" });
    expect(error).toBeNull();
    const { data } = await w.alice.client.from("step_confirmations").select("step, confirmed_by, confirmed_at").eq("engagement_id", w.harbour2026);
    expect(data).toEqual([{ step: "columns", confirmed_by: w.erin.id, confirmed_at: expect.any(String) }]);
    expect(Date.parse(data![0].confirmed_at)).toBeGreaterThan(Date.parse("2020-01-01"));
    expect(await statuses(w)).toMatchObject({ columns: "done", accounts: "review", classification: "locked" });

    await confirmStep(w.erin.client, w.harbour2026, "accounts", before.basis);
    await confirmStep(w.erin.client, w.harbour2026, "classification", before.basis);
    expect(await statuses(w)).toMatchObject({ columns: "done", accounts: "done", classification: "done", ready: true });
  });

  it("doesn't let a reviewer confirm a step", async () => {
    const w = await world();
    const rita = await auditor(w.firmId, "Rita");
    const { error: addError } = await w.alice.client.from("engagement_members").insert({ engagement_id: w.harbour2026, user_id: rita.id, role: "reviewer" });
    if (addError) throw addError;
    const [tb] = [clean.files.currentTb!];
    await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [tb]);
    const basis = Object.values(await latestFileVersions(w.erin.client, w.harbour2026)).map((v) => v!.id);

    await expect(confirmStep(rita.client, w.harbour2026, "columns", basis)).rejects.toThrow(/row-level security/);
    const { data } = await rita.client.from("step_confirmations").select("step").eq("engagement_id", w.harbour2026);
    expect(data).toEqual([]);
  });

  it("hides confirmations from another team, and refuses a basis naming another engagement's files", async () => {
    const w = await world();
    await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [clean.files.currentTb!]);
    await uploadFiles(w.dan.client, w.bayside2026, "currentTb", [clean.files.currentTb!]);
    const harbourBasis = Object.values(await latestFileVersions(w.erin.client, w.harbour2026)).map((v) => v!.id);
    const baysideBasis = Object.values(await latestFileVersions(w.dan.client, w.bayside2026)).map((v) => v!.id);
    await confirmStep(w.erin.client, w.harbour2026, "columns", harbourBasis);

    const { data: seenByDan } = await w.dan.client.from("step_confirmations").select("step").eq("engagement_id", w.harbour2026);
    expect(seenByDan).toEqual([]);
    await expect(confirmStep(w.dan.client, w.harbour2026, "columns", baysideBasis)).rejects.toThrow();
    await expect(confirmStep(w.erin.client, w.harbour2026, "accounts", baysideBasis)).rejects.toThrow(/another engagement/);
  });

  it("marks confirmed steps for redoing when a new file version arrives, until they are confirmed again in order", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);
    const { basis } = await statuses(w);
    for (const step of ["columns", "accounts", "classification"] as const) await confirmStep(w.erin.client, w.harbour2026, step, basis);
    expect((await statuses(w)).ready).toBe(true);

    await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [clean.files.currentTb!]);
    const after = await statuses(w);
    expect(after).toMatchObject({ files: "done", columns: "redo", accounts: "redo", classification: "redo", ready: false });

    await confirmStep(w.erin.client, w.harbour2026, "columns", after.basis);
    expect(await statuses(w)).toMatchObject({ columns: "done", accounts: "redo", classification: "redo" });
    await confirmStep(w.erin.client, w.harbour2026, "accounts", after.basis);
    await confirmStep(w.erin.client, w.harbour2026, "classification", after.basis);
    expect((await statuses(w)).ready).toBe(true);

    // Confirming an earlier step again makes the later ones stale.
    await confirmStep(w.erin.client, w.harbour2026, "columns", after.basis);
    expect(await statuses(w)).toMatchObject({ columns: "done", accounts: "redo", classification: "redo", ready: false });
  });

  it("confirms in order only, saving the rule matches it was shown, and refuses while something needs a choice", async () => {
    const w = await world();
    const messy = await buildFixture("messy");
    await completeLastYear(w, messy);
    for (const [slot, value] of Object.entries(messy.files)) {
      if (value) await uploadFiles(w.erin.client, w.harbour2026, slot, Array.isArray(value) ? value : [value]);
    }
    await saveCycleChoice(w.erin.client, w.harbour2026, ["Revenue cycle"]);
    const e = harbour2026(w);

    expect(await confirmPreparationStep(w.erin.client, e, "accounts")).toEqual({ error: "Finish and confirm the earlier steps first." });
    // The journal export's headers ("Doc No.", "Dr", …) match by rule; confirming saves them.
    expect(await confirmPreparationStep(w.erin.client, e, "columns")).toEqual({ ok: "Column mapping confirmed. Next: account mapping." });
    const { data: maps } = await w.erin.client.from("column_maps").select("header, field, source").eq("client_id", w.harbour).eq("slot", "journals");
    expect(maps).toEqual(expect.arrayContaining(Object.entries(messy.columnMaps.journals!).map(([header, field]) => ({ header, field, source: "rule" }))));

    await saveAccountMap(w.erin.client, w.harbour, messy.accountMap, "manual");
    expect(await confirmPreparationStep(w.erin.client, e, "accounts")).toMatchObject({ ok: expect.stringMatching(/^Account mapping confirmed/) });
    expect(await confirmPreparationStep(w.erin.client, e, "classification")).toEqual({ error: "Every listed journal line needs a category (or Defer) first." });
    await saveClassifications(w.erin.client, w.harbour2026, messy.classifications);
    expect(await confirmPreparationStep(w.erin.client, e, "classification")).toMatchObject({ ok: expect.any(String) });
    expect((await statuses(w)).ready).toBe(true);

    const started = await startRun(w.harbour2026, { db: w.erin.client, admin: serviceClient() });
    expect(started.outcome).toBe("stopped");
  });

  it("never reads additional resources: they don't block or unsettle a step, and a run ignores them", async () => {
    const w = await world();
    await completeLastYear(w, clean);
    await prepare(w, clean);
    const { basis } = await statuses(w);
    for (const step of ["columns", "accounts", "classification"] as const) await confirmStep(w.erin.client, w.harbour2026, step, basis);

    const pdf = { name: "Board minutes.pdf", data: new TextEncoder().encode("%PDF-1.4 minutes") };
    const docx = { name: "Contract.docx", data: clean.files.clientStatements!.data };
    await uploadFiles(w.erin.client, w.harbour2026, "additional", [pdf, docx]);

    const after = await statuses(w);
    expect(after).toMatchObject({ ready: true, basis });
    const started = await startRun(w.harbour2026, { db: w.erin.client, admin: serviceClient() });
    const { data: run } = await w.erin.client.from("runs").select("outcome, file_version_ids").eq("id", started.runId).single();
    const additional = (await latestFileVersions(w.erin.client, w.harbour2026)).additional!;
    expect(run!.outcome).toBe("statements-examined");
    expect(run!.file_version_ids).not.toContain(additional.id);
    expect(additional.files.map((f) => f.name)).toEqual(["Board minutes.pdf", "Contract.docx"]);
  });
});
