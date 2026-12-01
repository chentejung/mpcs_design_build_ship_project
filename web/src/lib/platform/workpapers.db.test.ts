import { beforeAll, describe, expect, it } from "vitest";
import { serviceClient, world } from "@/test-support/db";

type World = Awaited<ReturnType<typeof world>>;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const blob = (text: string, type = XLSX_TYPE) => new Blob([text], { type });

describe("file versions", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("lets a preparer upload a file version that the team can read and others can't", async () => {
    const path = `${w.harbour2026}/current-tb/1/tb.xlsx`;
    const upload = await w.erin.client.storage.from("engagement-files").upload(path, blob("tb"));
    const version = await w.erin.client.rpc("store_file_version", { p_engagement_id: w.harbour2026, p_slot: "current-tb", p_files: [{ name: "tb.xlsx", path, size: 2 }] });

    const teamRead = await w.alice.client.storage.from("engagement-files").download(path);
    const outsiderRead = await w.dan.client.storage.from("engagement-files").download(path);
    const outsiderRows = await w.dan.client.from("file_versions").select("id").eq("engagement_id", w.harbour2026);

    expect(upload.error).toBeNull();
    expect(version.data).toMatchObject({ version: 1, replaced: null });
    expect(await teamRead.data?.text()).toBe("tb");
    expect(outsiderRead.data).toBeNull();
    expect(outsiderRows.data).toEqual([]);
  });

  it("never lets a version be changed or deleted directly, or a stored file overwritten", async () => {
    const { data: first } = await w.alice.client.from("file_versions").select("id").eq("engagement_id", w.harbour2026).single();
    await w.alice.client.from("file_versions").update({ slot: "journals" }).eq("id", first!.id);
    await w.alice.client.from("file_versions").delete().eq("id", first!.id);
    const direct = await w.erin.client.from("file_versions").insert({ engagement_id: w.harbour2026, slot: "current-tb", files: [{ name: "x.xlsx", path: `${w.harbour2026}/current-tb/2/x.xlsx`, size: 1 }] });
    const overwrite = await w.erin.client.storage.from("engagement-files").upload(`${w.harbour2026}/current-tb/1/tb.xlsx`, blob("x"), { upsert: true });
    const held = await w.erin.client.storage.from("engagement-files").remove([`${w.harbour2026}/current-tb/1/tb.xlsx`]);
    const { data } = await w.alice.client.from("file_versions").select("version, slot").eq("engagement_id", w.harbour2026).order("version");

    expect(direct.error?.code).toBe("42501");
    expect(overwrite.error).not.toBeNull();
    // Storage reports what it removed: nothing, because a version holds the file.
    expect(held.data ?? []).toEqual([]);
    expect(await (await w.alice.client.storage.from("engagement-files").download(`${w.harbour2026}/current-tb/1/tb.xlsx`)).data?.text()).toBe("tb");
    expect(data).toEqual([{ version: 1, slot: "current-tb" }]);
  });

  it("refuses uploads to another team's engagement", async () => {
    const upload = await w.dan.client.storage.from("engagement-files").upload(`${w.harbour2026}/journals/1/j.xlsx`, blob("j"));
    const row = await w.dan.client.rpc("store_file_version", { p_engagement_id: w.harbour2026, p_slot: "journals", p_files: [{ name: "j.xlsx", path: `${w.harbour2026}/journals/1/j.xlsx`, size: 1 }] });

    expect(upload.error).not.toBeNull();
    expect(row.error?.code).toBe("42501");
  });
});

describe("mappings carried forward per client", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("lets next year's team read the account mapping confirmed last year, but not another client's team", async () => {
    const saved = await w.bob.client
      .from("account_maps")
      .upsert({ client_id: w.harbour, account: "1100", account_name: "Trade receivables control", statement_line: "Trade receivables", source: "rule" });
    const nextYear = await w.erin.client.from("account_maps").select("account, statement_line").eq("client_id", w.harbour);
    const otherTeam = await w.dan.client.from("account_maps").select("account").eq("client_id", w.harbour);

    expect(saved.error).toBeNull();
    expect(nextYear.data).toEqual([{ account: "1100", statement_line: "Trade receivables" }]);
    expect(otherTeam.data).toEqual([]);
  });

  it("lets the team confirm column mappings for the client, recording who confirmed", async () => {
    const saved = await w.erin.client
      .from("column_maps")
      .upsert({ client_id: w.harbour, slot: "journals", header: "Doc No.", field: "Entry number", source: "ai" })
      .select("confirmed_by")
      .single();
    const outsider = await w.dan.client.from("column_maps").upsert({ client_id: w.harbour, slot: "journals", header: "Doc No.", field: "Date", source: "manual" });

    expect(saved.data).toEqual({ confirmed_by: w.erin.id });
    expect(outsider.error?.code).toBe("42501");
  });
});

describe("classifications", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("lets the team confirm or defer a journal line's category on its engagement only", async () => {
    const confirmed = await w.erin.client
      .from("classifications")
      .upsert({ engagement_id: w.harbour2026, line_id: "ar-row-40", category: "receipt", source: "ai", reasoning: "Suspense cleared to a customer." });
    const deferred = await w.erin.client.from("classifications").upsert({ engagement_id: w.harbour2026, line_id: "ar-row-41", category: "deferred", source: "manual" });
    const outsider = await w.dan.client.from("classifications").upsert({ engagement_id: w.harbour2026, line_id: "ar-row-42", category: "receipt", source: "manual" });
    const { data } = await w.alice.client.from("classifications").select("line_id, category").eq("engagement_id", w.harbour2026).order("line_id");

    expect([confirmed.error, deferred.error]).toEqual([null, null]);
    expect(outsider.error?.code).toBe("42501");
    expect(data).toEqual([
      { line_id: "ar-row-40", category: "receipt" },
      { line_id: "ar-row-41", category: "deferred" },
    ]);
  });
});

describe("runs and dispositions", () => {
  let w: World;
  let runId: string;
  beforeAll(async () => {
    w = await world();
    // Runs are written by the server after it runs the engine; arranged here the same way.
    const { data, error } = await serviceClient()
      .from("runs")
      .insert({
        engagement_id: w.harbour2026,
        started_by: w.erin.id,
        file_version_ids: [],
        settings: {},
        preparation: {},
        outcome: "statements-examined",
        result: { closingBalances: { accounts: { "1100": 120000 } } },
      })
      .select("id, number")
      .single();
    if (error) throw error;
    runId = data.id;
  });

  it("doesn't let anyone write a run from the browser, so results come only from the server", async () => {
    const forged = await w.erin.client
      .from("runs")
      .insert({ engagement_id: w.harbour2026, started_by: w.erin.id, file_version_ids: [], settings: {}, preparation: {}, outcome: "statements-examined", result: {} });
    await w.alice.client.from("runs").update({ outcome: "stopped" }).eq("id", runId);
    const { data } = await w.alice.client.from("runs").select("number, outcome").eq("engagement_id", w.harbour2026);

    expect(forged.error?.code).toBe("42501");
    expect(data).toEqual([{ number: 1, outcome: "statements-examined" }]);
  });

  it("hides runs from other teams", async () => {
    const { data } = await w.dan.client.from("runs").select("id").eq("engagement_id", w.harbour2026);

    expect(data).toEqual([]);
  });

  it("lets a preparer record a disposition as its author, and nobody edit it afterwards", async () => {
    const recorded = await w.erin.client
      .from("dispositions")
      .insert({ engagement_id: w.harbour2026, run_id: runId, flag_key: "statement-amount|Revenue||", outcome: "corrected-by-client", note: "Client corrected the digits." })
      .select("id, author")
      .single();
    await w.erin.client.from("dispositions").update({ note: "changed" }).eq("id", recorded.data!.id);
    const outsider = await w.dan.client
      .from("dispositions")
      .insert({ engagement_id: w.harbour2026, run_id: runId, flag_key: "x", outcome: "explained", note: "n" });
    const { data } = await w.alice.client.from("dispositions").select("note").eq("id", recorded.data!.id).single();

    expect(recorded.data!.author).toBe(w.erin.id);
    expect(outsider.error?.code).toBe("42501");
    expect(data).toEqual({ note: "Client corrected the digits." });
  });
});

describe("last year's audited position", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
    await serviceClient()
      .from("runs")
      .insert({
        engagement_id: w.harbour2025,
        started_by: w.bob.id,
        file_version_ids: [],
        settings: {},
        preparation: {},
        outcome: "statements-examined",
        result: { closingBalances: { accounts: { "1100": 98000 } } },
      });
  });

  it("shows 'opening balances pending' to next year's team until last year is completed", async () => {
    const { data } = await w.erin.client.rpc("prior_year_position", { p_engagement_id: w.harbour2026 });

    expect(data).toBeNull();
  });

  it("publishes the closing balances on completion, readable by next year's team who weren't on last year's", async () => {
    await w.alice.client.rpc("complete_engagement", { p_engagement_id: w.harbour2025 });
    const { data } = await w.erin.client.rpc("prior_year_position", { p_engagement_id: w.harbour2026 });
    const lastYearsRuns = await w.erin.client.from("runs").select("id").eq("engagement_id", w.harbour2025);
    const lastYearsFiles = await w.erin.client.from("file_versions").select("id").eq("engagement_id", w.harbour2025);

    expect(data).toEqual({ accounts: { "1100": 98000 } });
    expect(lastYearsRuns.data).toEqual([]);
    expect(lastYearsFiles.data).toEqual([]);
  });

  it("refuses last year's position to someone not on this year's team", async () => {
    const { error } = await w.dan.client.rpc("prior_year_position", { p_engagement_id: w.harbour2026 });

    expect(error?.code).toBe("42501");
  });
});

describe("who can prepare", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("answers yes for the engagement's preparers and manager, no for anyone else", async () => {
    const answers = await Promise.all(
      [w.erin, w.alice, w.dan, w.carol].map(async (who) => (await who.client.rpc("can_prepare", { p_engagement_id: w.harbour2026 })).data),
    );

    expect(answers).toEqual([true, true, false, false]);
  });
});

describe("cached AI suggestions", () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it("lets only the server store an answer, which the team can read and other teams can't", async () => {
    const byPreparer = await w.erin.client.from("suggestions").insert({ engagement_id: w.harbour2026, question_key: "k0", answer: { suggestions: ["planted"] } });
    const byServer = await serviceClient().from("suggestions").insert({ engagement_id: w.harbour2026, question_key: "k1", answer: { suggestions: [] } });
    const team = await w.alice.client.from("suggestions").select("question_key, answer").eq("engagement_id", w.harbour2026);
    const outsider = await w.dan.client.from("suggestions").select("answer").eq("engagement_id", w.harbour2026);

    expect(byPreparer.error?.code).toBe("42501");
    expect(byServer.error).toBeNull();
    expect(team.data).toEqual([{ question_key: "k1", answer: { suggestions: [] } }]);
    expect(outsider.data).toEqual([]);
  });

  it("keeps the first answer when two requests store the same question", async () => {
    const again = await serviceClient()
      .from("suggestions")
      .upsert({ engagement_id: w.harbour2026, question_key: "k1", answer: { suggestions: ["later"] } }, { ignoreDuplicates: true });
    const { data } = await w.erin.client.from("suggestions").select("answer").eq("engagement_id", w.harbour2026).eq("question_key", "k1");

    expect(again.error).toBeNull();
    expect(data).toEqual([{ answer: { suggestions: [] } }]);
  });

  it("allows each auditor 30 model calls an hour, counted separately", async () => {
    const claims: boolean[] = [];
    for (let i = 0; i < 31; i++) claims.push((await w.erin.client.rpc("claim_suggestion_call")).data);
    const someoneElse = (await w.alice.client.rpc("claim_suggestion_call")).data;

    expect(claims.slice(0, 30).every(Boolean)).toBe(true);
    expect(claims[30]).toBe(false);
    expect(someoneElse).toBe(true);
  });
});
