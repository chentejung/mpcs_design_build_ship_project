import { beforeAll, describe, expect, it } from "vitest";
import { anonClient, auditor, defaultSettings, firm, serviceClient, type Auditor } from "@/test-support/db";

describe("engagement access", () => {
  let carol: Auditor, alice: Auditor, bob: Auditor;
  let harbourEngagement: string, harbourClient: string;

  beforeAll(async () => {
    const firmId = await firm();
    carol = await auditor(firmId, "Carol", { firmAdmin: true });
    alice = await auditor(firmId, "Alice");
    bob = await auditor(firmId, "Bob");

    const { data: client, error } = await carol.client.from("clients").insert({ firm_id: firmId, name: "Harbour Trading Ltd" }).select("id").single();
    if (error) throw error;
    harbourClient = client.id;
    const { data: engagementId, error: openError } = await carol.client.rpc("open_engagement", {
      p_client_id: client.id,
      p_reporting_year: 2026,
      p_manager_id: alice.id,
      p_settings: defaultSettings,
    });
    if (openError) throw openError;
    harbourEngagement = engagementId;
  });

  it("shows an engagement to its manager, with the client and their role", async () => {
    const { data } = await alice.client
      .from("engagements")
      .select("id, reporting_year, client:clients(name), engagement_members(user_id, role)")
      .eq("id", harbourEngagement);

    expect(data).toEqual([
      {
        id: harbourEngagement,
        reporting_year: 2026,
        client: { name: "Harbour Trading Ltd" },
        engagement_members: [{ user_id: alice.id, role: "manager" }],
      },
    ]);
  });

  it("hides the engagement and its client from an auditor who isn't on its team", async () => {
    const engagements = await bob.client.from("engagements").select("id");
    const clients = await bob.client.from("clients").select("id");

    expect(engagements.data).toEqual([]);
    expect(clients.data).toEqual([]);
  });

  it("doesn't let an auditor make themselves a firm admin", async () => {
    const { error } = await bob.client.from("profiles").update({ is_firm_admin: true }).eq("id", bob.id);

    expect(error?.code).toBe("42501");
  });

  it("lets only the firm admin create clients and open engagements", async () => {
    const { data: firmRow } = await bob.client.from("firms").select("id").single();
    const client = await bob.client.from("clients").insert({ firm_id: firmRow!.id, name: "Bob's own client" });
    const opened = await bob.client.rpc("open_engagement", {
      p_client_id: harbourClient,
      p_reporting_year: 2027,
      p_manager_id: bob.id,
      p_settings: defaultSettings,
    });

    expect(client.error?.code).toBe("42501");
    expect(opened.error?.code).toBe("42501");
  });

  it("hides everything from an auditor of another firm", async () => {
    const outsider = await auditor(await firm("Other firm"), "Olivia", { firmAdmin: true });

    const engagements = await outsider.client.from("engagements").select("id");
    const clients = await outsider.client.from("clients").select("id");
    const profiles = await outsider.client.from("profiles").select("id").neq("id", outsider.id);

    expect([engagements.data, clients.data, profiles.data]).toEqual([[], [], []]);
  });
});

describe("engagement team", () => {
  let alice: Auditor, bob: Auditor, dan: Auditor;
  let engagement: string;

  beforeAll(async () => {
    const firmId = await firm();
    const carol = await auditor(firmId, "Carol", { firmAdmin: true });
    alice = await auditor(firmId, "Alice");
    bob = await auditor(firmId, "Bob");
    dan = await auditor(firmId, "Dan");
    const { data: client } = await carol.client.from("clients").insert({ firm_id: firmId, name: "Bayside Co" }).select("id").single();
    const { data } = await carol.client.rpc("open_engagement", {
      p_client_id: client!.id,
      p_reporting_year: 2026,
      p_manager_id: alice.id,
      p_settings: defaultSettings,
    });
    engagement = data;
  });

  it("lets the manager add a preparer, who then sees the engagement", async () => {
    const { error } = await alice.client.from("engagement_members").insert({ engagement_id: engagement, user_id: bob.id, role: "preparer" });
    const { data } = await bob.client.from("engagements").select("id");

    expect(error).toBeNull();
    expect(data).toEqual([{ id: engagement }]);
  });

  it("doesn't let a preparer add people to the team", async () => {
    const { error } = await bob.client.from("engagement_members").insert({ engagement_id: engagement, user_id: dan.id, role: "reviewer" });

    expect(error?.code).toBe("42501");
  });

  it("lets the manager remove someone, who then loses access", async () => {
    await alice.client.from("engagement_members").insert({ engagement_id: engagement, user_id: dan.id, role: "reviewer" });
    const { error } = await alice.client.from("engagement_members").delete().eq("engagement_id", engagement).eq("user_id", dan.id);
    const { data } = await dan.client.from("engagements").select("id");

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

describe("engagement settings", () => {
  let alice: Auditor, bob: Auditor;
  let engagement: string;

  beforeAll(async () => {
    const firmId = await firm();
    const carol = await auditor(firmId, "Carol", { firmAdmin: true });
    alice = await auditor(firmId, "Alice");
    bob = await auditor(firmId, "Bob");
    const { data: client } = await carol.client.from("clients").insert({ firm_id: firmId, name: "Harbour Trading Ltd" }).select("id").single();
    const { data } = await carol.client.rpc("open_engagement", {
      p_client_id: client!.id,
      p_reporting_year: 2026,
      p_manager_id: alice.id,
      p_settings: defaultSettings,
    });
    engagement = data;
    await alice.client.from("engagement_members").insert({ engagement_id: engagement, user_id: bob.id, role: "preparer" });
  });

  it("lets the manager change the materiality figures", async () => {
    const { data, error } = await alice.client
      .from("engagements")
      .update({ performance_materiality: 20000, clearly_trivial: 1000 })
      .eq("id", engagement)
      .select("performance_materiality, clearly_trivial");

    expect(error).toBeNull();
    expect(data).toEqual([{ performance_materiality: 20000, clearly_trivial: 1000 }]);
  });

  it("doesn't let a preparer change the settings", async () => {
    await bob.client.from("engagements").update({ performance_materiality: 1 }).eq("id", engagement);
    const { data } = await bob.client.from("engagements").select("performance_materiality").eq("id", engagement).single();

    expect(data!.performance_materiality).not.toBe(1);
  });

  it("locks the framework, year and client once the engagement is created", async () => {
    const framework = await alice.client.from("engagements").update({ framework: "US GAAP" }).eq("id", engagement);
    const year = await alice.client.from("engagements").update({ reporting_year: 2025 }).eq("id", engagement);

    expect(framework.error?.code).toBe("42501");
    expect(year.error?.code).toBe("42501");
  });
});

describe("completing an engagement", () => {
  let alice: Auditor, bob: Auditor, dan: Auditor;
  let engagement: string;

  beforeAll(async () => {
    const firmId = await firm();
    const carol = await auditor(firmId, "Carol", { firmAdmin: true });
    alice = await auditor(firmId, "Alice");
    bob = await auditor(firmId, "Bob");
    dan = await auditor(firmId, "Dan");
    const { data: client } = await carol.client.from("clients").insert({ firm_id: firmId, name: "Harbour Trading Ltd" }).select("id").single();
    const { data } = await carol.client.rpc("open_engagement", {
      p_client_id: client!.id,
      p_reporting_year: 2025,
      p_manager_id: alice.id,
      p_settings: { ...defaultSettings, period_start: "2025-01-01", year_end: "2025-12-31" },
    });
    engagement = data;
    await alice.client.from("engagement_members").insert({ engagement_id: engagement, user_id: bob.id, role: "preparer" });
  });

  /** Runs are written by the server after it runs the engine; arranged here the same way. */
  async function arrangeRun(outcome: "stopped" | "statements-examined", closingBalances: object | null) {
    const { error } = await serviceClient().from("runs").insert({
      engagement_id: engagement,
      started_by: bob.id,
      file_version_ids: [],
      settings: {},
      preparation: {},
      outcome,
      result: { closingBalances },
    });
    if (error) throw error;
  }

  it("doesn't let a preparer complete the engagement", async () => {
    const { error } = await bob.client.rpc("complete_engagement", { p_engagement_id: engagement });

    expect(error?.code).toBe("42501");
  });

  it("refuses to complete an engagement that has never been run, leaving it open", async () => {
    const { error } = await alice.client.rpc("complete_engagement", { p_engagement_id: engagement });
    const { data } = await alice.client.from("engagements").select("status").eq("id", engagement).single();

    expect(error?.code).toBe("22023");
    expect(error?.message).toMatch(/no closing balances/);
    expect(data!.status).toBe("open");
  });

  it("refuses to complete when the latest run stopped, so it has no closing balances", async () => {
    await arrangeRun("stopped", null);
    const { error } = await alice.client.rpc("complete_engagement", { p_engagement_id: engagement });
    const { data } = await alice.client.from("engagements").select("status").eq("id", engagement).single();

    expect(error?.code).toBe("22023");
    expect(data!.status).toBe("open");
  });

  it("lets the manager complete it, after which nobody can change its settings or team", async () => {
    await arrangeRun("statements-examined", { accounts: { "1100": 98000 } });
    const completed = await alice.client.rpc("complete_engagement", { p_engagement_id: engagement });
    await alice.client.from("engagements").update({ performance_materiality: 1 }).eq("id", engagement);
    await alice.client.from("engagement_members").insert({ engagement_id: engagement, user_id: dan.id, role: "reviewer" });
    await alice.client.from("engagement_members").delete().eq("engagement_id", engagement).eq("user_id", bob.id);
    const { data } = await alice.client
      .from("engagements")
      .select("status, performance_materiality, engagement_members(user_id)")
      .eq("id", engagement)
      .single();

    expect(completed.error).toBeNull();
    expect(data!.status).toBe("completed");
    expect(data!.performance_materiality).toBe(defaultSettings.performance_materiality);
    expect(data!.engagement_members.map((m) => m.user_id).sort()).toEqual([alice.id, bob.id].sort());
  });
});

describe("table grants", () => {
  const TABLES = ["profiles", "firms", "clients", "engagements", "engagement_members", "file_versions", "column_maps", "account_maps", "classifications", "runs", "dispositions", "suggestions", "step_confirmations", "engagement_cycles"];

  it("gives someone who isn't signed in no access to any table", async () => {
    const codes = await Promise.all(TABLES.map(async (t) => (await anonClient().from(t).select("*").limit(1)).error?.code));

    expect(codes).toEqual(TABLES.map(() => "42501"));
  });

  it("refuses changes no policy allows, even to the firm admin", async () => {
    const firmId = await firm();
    const carol = await auditor(firmId, "Carol", { firmAdmin: true });
    const renameFirm = await carol.client.from("firms").update({ name: "Renamed" }).eq("id", firmId);
    const deleteClients = await carol.client.from("clients").delete().eq("firm_id", firmId);

    expect(renameFirm.error?.code).toBe("42501");
    expect(deleteClients.error?.code).toBe("42501");
  });
});
