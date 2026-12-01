import { beforeAll, describe, expect, it } from "vitest";
import { buildFixture, type Fixture } from "@/lib/engine/fixtures";
import { auditor, defaultSettings, serviceClient, world } from "@/test-support/db";
import { BUCKET, latestFileVersions, loadCycleChoice, saveCycleChoice, uploadFiles, versionUse } from "./workspace";
import { chooseCycles } from "./confirm";
import { getPreparation } from "./preparation";
import { startRun } from "./startRun";

type World = Awaited<ReturnType<typeof world>>;

const file = (name: string, text: string) => ({ name, data: new TextEncoder().encode(text) });
const harbour2026 = (w: World) => ({ id: w.harbour2026, client_id: w.harbour, period_start: "2026-01-01", year_end: "2026-12-31" });

/** Records a run that used the given file versions, as the server would after running the engine. */
async function recordRun(w: World, versionIds: string[]) {
  const { error } = await serviceClient()
    .from("runs")
    .insert({ engagement_id: w.harbour2026, started_by: w.erin.id, file_version_ids: versionIds, settings: {}, preparation: {}, outcome: "stopped", result: {} });
  if (error) throw error;
}

const versionsOf = async (w: World, slot: string) =>
  (await w.alice.client.from("file_versions").select("id, version, files").eq("engagement_id", w.harbour2026).eq("slot", slot).order("version")).data as {
    id: string;
    version: number;
    files: { name: string; path: string }[];
  }[];

describe("uploading before and after a run", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("replaces the latest version while no run has used it, removing its files", async () => {
    const first = await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [file("tb.xlsx", "one")]);
    const [v1] = await versionsOf(w, "currentTb");
    const second = await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [file("tb-fixed.xlsx", "two")]);
    const after = await versionsOf(w, "currentTb");
    const oldFile = await w.alice.client.storage.from(BUCKET).download(v1.files[0].path);

    expect(first).toMatchObject({ version: 1, replaced: false });
    expect(second).toMatchObject({ version: 1, replaced: true });
    expect(second.id).not.toBe(first.id);
    expect(after.map((v) => [v.version, v.files.map((f) => f.name)])).toEqual([[1, ["tb-fixed.xlsx"]]]);
    expect(oldFile.data).toBeNull();
  });

  it("adds the next version once a run has used the latest, and keeps the used one and its files", async () => {
    const [used] = await versionsOf(w, "currentTb");
    await recordRun(w, [used.id]);
    const next = await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [file("tb-v2.xlsx", "three")]);
    const again = await uploadFiles(w.erin.client, w.harbour2026, "currentTb", [file("tb-v2b.xlsx", "four")]);
    const after = await versionsOf(w, "currentTb");
    const usedFile = await w.alice.client.storage.from(BUCKET).download(used.files[0].path);

    expect(next).toMatchObject({ version: 2, replaced: false });
    // Version 2 hasn't been used by a run yet, so the next upload replaces it.
    expect(again).toMatchObject({ version: 2, replaced: true });
    expect(after.map((v) => [v.version, v.files.map((f) => f.name)])).toEqual([
      [1, ["tb-fixed.xlsx"]],
      [2, ["tb-v2b.xlsx"]],
    ]);
    expect(await usedFile.data?.text()).toBe("two");
    expect((await versionUse(w.alice.client, w.harbour2026)).get(used.id)).toEqual([1]);
  });

  it("never lets anyone delete a version a run used, or its stored files", async () => {
    const [used] = await versionsOf(w, "currentTb");
    await w.erin.client.from("file_versions").delete().eq("id", used.id);
    const removed = await w.erin.client.storage.from(BUCKET).remove([used.files[0].path]);

    expect(removed.data ?? []).toEqual([]);
    expect((await versionsOf(w, "currentTb")).map((v) => v.id)).toContain(used.id);
    expect(await (await w.alice.client.storage.from(BUCKET).download(used.files[0].path)).data?.text()).toBe("two");
  });

  it("keeps every upload of additional resources", async () => {
    await uploadFiles(w.erin.client, w.harbour2026, "additional", [file("minutes.pdf", "a")]);
    await uploadFiles(w.erin.client, w.harbour2026, "additional", [file("contract.pdf", "b")]);
    expect((await versionsOf(w, "additional")).map((v) => v.version)).toEqual([1, 2]);
  });

  it("doesn't let a reviewer or another team upload or remove files", async () => {
    const rita = await auditor(w.firmId, "Rita");
    await w.alice.client.from("engagement_members").insert({ engagement_id: w.harbour2026, user_id: rita.id, role: "reviewer" });
    const [latest] = (await versionsOf(w, "currentTb")).slice(-1);

    await expect(uploadFiles(rita.client, w.harbour2026, "currentTb", [file("tb.xlsx", "x")])).rejects.toThrow();
    const byRpc = await rita.client.rpc("store_file_version", { p_engagement_id: w.harbour2026, p_slot: "currentTb", p_files: latest.files });
    const byDan = await w.dan.client.rpc("store_file_version", { p_engagement_id: w.harbour2026, p_slot: "currentTb", p_files: latest.files });
    const removed = await rita.client.storage.from(BUCKET).remove([latest.files[0].path]);

    expect(byRpc.error?.code).toBe("42501");
    expect(byDan.error?.code).toBe("42501");
    expect(removed.data ?? []).toEqual([]);
    expect((await versionsOf(w, "currentTb")).slice(-1)[0].id).toBe(latest.id);
  });

  it("refuses files stored under another engagement's folder", async () => {
    const { error } = await w.erin.client.rpc("store_file_version", {
      p_engagement_id: w.harbour2026,
      p_slot: "currentTb",
      p_files: [{ name: "tb.xlsx", path: `${w.bayside2026}/currentTb/x/tb.xlsx`, size: 1 }],
    });
    expect(error?.code).toBe("22023");
  });

  it("stops replacing once the engagement is completed", async () => {
    await serviceClient().from("engagements").update({ status: "completed" }).eq("id", w.harbour2026);
    await expect(uploadFiles(w.erin.client, w.harbour2026, "currentTb", [file("late.xlsx", "x")])).rejects.toThrow();
    await serviceClient().from("engagements").update({ status: "open" }).eq("id", w.harbour2026);
  });
});

describe("choosing the cycles to examine", () => {
  let clean: Fixture;
  beforeAll(async () => {
    clean = await buildFixture("clean");
  });

  it("lets a preparer choose cycles the team can read, stamping who and when, hidden from other teams", async () => {
    const w = await world();
    const { error } = await w.erin.client.from("engagement_cycles").insert({ engagement_id: w.harbour2026, cycles: ["Revenue cycle"], confirmed_by: w.alice.id, confirmed_at: "2000-01-01T00:00:00Z" });
    const choice = await loadCycleChoice(w.alice.client, w.harbour2026);
    const outsider = await w.dan.client.from("engagement_cycles").select("cycles").eq("engagement_id", w.harbour2026);

    expect(error).toBeNull();
    expect(choice).toMatchObject({ cycles: ["Revenue cycle"], confirmed_by: w.erin.id });
    expect(Date.parse(choice!.confirmed_at)).toBeGreaterThan(Date.parse("2020-01-01"));
    expect(outsider.data).toEqual([]);
  });

  it("doesn't let a reviewer or another team choose, and refuses an empty choice", async () => {
    const w = await world();
    const rita = await auditor(w.firmId, "Rita");
    await w.alice.client.from("engagement_members").insert({ engagement_id: w.harbour2026, user_id: rita.id, role: "reviewer" });

    await expect(saveCycleChoice(rita.client, w.harbour2026, ["Tax cycle"])).rejects.toThrow(/row-level security/);
    await expect(saveCycleChoice(w.dan.client, w.harbour2026, ["Tax cycle"])).rejects.toThrow();
    await expect(saveCycleChoice(w.erin.client, w.harbour2026, [])).rejects.toThrow();
    expect(await loadCycleChoice(w.alice.client, w.harbour2026)).toBeNull();
  });

  it("asks for the revenue files and classification only when the revenue cycle is chosen, and runs the chosen cycles", async () => {
    const w = await world();
    await serviceClient().from("engagements").update({ status: "completed", completed_at: new Date().toISOString(), closing: clean.prior }).eq("id", w.harbour2025);
    for (const slot of ["currentTb", "journals", "clientStatements"] as const) {
      const value = clean.files[slot]!;
      await uploadFiles(w.erin.client, w.harbour2026, slot, Array.isArray(value) ? value : [value]);
    }
    const e = harbour2026(w);

    expect(await chooseCycles(w.erin.client, e, [])).toEqual({ error: "Choose at least one cycle to examine." });
    expect(await chooseCycles(w.erin.client, e, ["Tax cycle", "Nope"])).toEqual({ error: "Choose only cycles from the list." });
    expect(await chooseCycles(w.erin.client, e, ["Tax cycle", "Equity cycle"])).toMatchObject({ ok: expect.stringContaining("Tax cycle, Equity cycle") });
    const tax = await getPreparation(w.erin.client, e);
    expect([tax.cycles.chosen, tax.cycleFiles.status, tax.files.status, tax.classification.status]).toEqual([["Tax cycle", "Equity cycle"], "skipped", "done", "skipped"]);

    await chooseCycles(w.erin.client, e, ["Revenue cycle"]);
    const revenue = await getPreparation(w.erin.client, e);
    expect([revenue.cycleFiles.status, revenue.files.status, revenue.classification.status]).toEqual(["todo", "todo", "locked"]);
    expect(revenue.slots.filter((s) => s.template.cycle).map((s) => s.template.id)).toHaveLength(4);

    // The run reads the chosen cycles and records them with its preparation.
    const { runId } = await startRun(w.harbour2026, { db: w.erin.client, admin: serviceClient() });
    const { data: run } = await w.erin.client.from("runs").select("preparation, file_version_ids").eq("id", runId).single();
    const latest = await latestFileVersions(w.erin.client, w.harbour2026);
    expect(run!.preparation.cycles).toEqual(["Revenue cycle"]);
    expect([...run!.file_version_ids].sort()).toEqual([latest.currentTb!.id, latest.journals!.id, latest.clientStatements!.id].sort());
  });
});

describe("group engagements", () => {
  it("is off by default, settable when the engagement is opened, and switched by the manager only", async () => {
    const w = await world();
    const { data: single } = await w.alice.client.from("engagements").select("is_group").eq("id", w.harbour2026).single();
    const { data: groupId, error } = await w.carol.client.rpc("open_engagement", {
      p_client_id: w.bayside,
      p_reporting_year: 2027,
      p_manager_id: w.dan.id,
      p_settings: { ...defaultSettings, period_start: "2027-01-01", year_end: "2027-12-31", is_group: true },
    });
    const { data: group } = await w.dan.client.from("engagements").select("is_group").eq("id", groupId).single();
    const byPreparer = await w.erin.client.from("engagements").update({ is_group: true }).eq("id", w.harbour2026).select("id");
    const byManager = await w.alice.client.from("engagements").update({ is_group: true }).eq("id", w.harbour2026).select("is_group");

    expect(single).toEqual({ is_group: false });
    expect(error).toBeNull();
    expect(group).toEqual({ is_group: true });
    expect(byPreparer.data ?? []).toEqual([]);
    expect(byManager.data).toEqual([{ is_group: true }]);
  });
});
