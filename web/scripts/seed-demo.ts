/**
 * Seeds the fair demo: one firm, Carol (firm admin), Alice and Bob, and four clients. It also writes
 * each client's FY2026 files to demo-files/ for uploading in the demo.
 *   - Harbour Trading Ltd (clean): Alice manages. FY2025 completed, FY2026 open; last year's account
 *     mapping carried forward.
 *   - Bayside Co (messy): Bob manages, Alice prepares. FY2025 completed, FY2026 open; no mapping carried
 *     forward, and its journal export uses the client's own headers, so both mapping steps can be shown.
 *   - Meridian Group plc (a group, consolidated TB): Alice manages, Bob prepares. FY2025
 *     completed (with last year's monthly postings, for the change analysis's month comparison), FY2026
 *     open; both are group engagements; last year's mapping carried forward.
 *   - Northwind Foods Ltd (first year on the platform): Bob manages, Alice reviews. FY2026 open only, so
 *     its opening balances and comparatives come from last year's audited TB and statements, which are
 *     among its demo files.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… DEMO_PASSWORD=… npm run seed:demo
 *
 * Safe to re-run: when the demo firm already exists it adds only the clients it does not yet have
 * (the demo files are rewritten). Each FY2025 closing is the fixture's `prior` (a PriorYear on the IAS 1
 * statements template, FY2026 v2, whose figures are keyed by its face captions, e.g. "Trade and other
 * receivables"), and the carried-forward mappings map each account to its note line (e.g. 1300 →
 * Prepayments, 2100 → Accrued expenses). A database seeded on FY2026 v1 still runs: v1 line names
 * resolve to the note lines that took them over and v1 captions still give the comparatives, but the
 * notes group v1 mappings coarsely until the demo firm is removed and seeded again. To rewrite only
 * the demo files, without touching any database:
 *
 *   npx tsx scripts/write-demo-files.ts
 */
import { createClient } from "@supabase/supabase-js";
import type { Fixture } from "../src/lib/engine/fixtures";
import { writeAllDemoFiles } from "./write-demo-files";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const password = process.env.DEMO_PASSWORD;
if (!url || !secret || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and DEMO_PASSWORD.");
  process.exit(1);
}
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const FIRM = "Demo Audit LLP";

const settings = (year: number, f: Fixture) => ({
  period_start: `${year}-01-01`,
  year_end: `${year}-12-31`,
  framework: "IFRS",
  currency: "GBP",
  presentation_unit: f.settings.presentationUnit,
  performance_materiality: f.settings.performanceMateriality,
  clearly_trivial: f.settings.clearlyTrivial,
  fluctuation_percent: f.settings.fluctuationPercent,
  fluctuation_amount: f.settings.fluctuationAmount,
  is_group: f.settings.group ?? false,
});

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw error;
  if (data === null || data === undefined) throw new Error("No data returned");
  return data;
}

async function check(p: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await p;
  if (error) throw error;
}

const people = { carol: "Carol Admin", alice: "Alice Tan", bob: "Bob Lee" } as const;
type Person = keyof typeof people;
const employeeId = (key: Person) => `DEMO-${key.toUpperCase()}`;

/** The demo cast: created with the firm, or found by employee id when the firm already exists. */
async function cast(firmId: string, created: boolean): Promise<Record<Person, string>> {
  const ids = { carol: "", alice: "", bob: "" } as Record<Person, string>;
  for (const [key, fullName] of Object.entries(people) as [Person, string][]) {
    if (!created) {
      const [profile] = await must(db.from("profiles").select("id").eq("firm_id", firmId).eq("employee_id", employeeId(key)));
      if (!profile) throw new Error(`"${FIRM}" exists but has no ${fullName} (${employeeId(key)}); remove the demo firm and seed again.`);
      ids[key] = profile.id;
      continue;
    }
    const { data, error } = await db.auth.admin.createUser({
      email: `${key}@demo.test`,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, employee_id: employeeId(key) },
    });
    if (error) throw error;
    ids[key] = data.user.id;
    await check(db.from("profiles").update({ firm_id: firmId, is_firm_admin: key === "carol" }).eq("id", data.user.id));
  }
  return ids;
}

async function main() {
  const [clean, messy, group, firstYear] = await writeAllDemoFiles();

  const existing = await must(db.from("firms").select("id").eq("name", FIRM));
  const firm = existing[0] ?? (await must(db.from("firms").insert({ name: FIRM }).select("id").single()));
  const ids = await cast(firm.id, !existing.length);

  const clients: {
    f: Fixture;
    manager: string;
    others: { id: string; role: "preparer" | "reviewer" }[];
    /** Completed FY2025 engagement, publishing last year's closing. */
    priorEngagement: boolean;
    carryMapping: boolean;
  }[] = [
    { f: clean, manager: ids.alice, others: [], priorEngagement: true, carryMapping: true },
    { f: messy, manager: ids.bob, others: [{ id: ids.alice, role: "preparer" }], priorEngagement: true, carryMapping: false },
    { f: group, manager: ids.alice, others: [{ id: ids.bob, role: "preparer" }], priorEngagement: true, carryMapping: true },
    { f: firstYear, manager: ids.bob, others: [{ id: ids.alice, role: "reviewer" }], priorEngagement: false, carryMapping: false },
  ];
  const added: string[] = [];
  for (const c of clients) {
    const already = await must(db.from("clients").select("id").eq("firm_id", firm.id).eq("name", c.f.client));
    if (already.length) continue;
    const client = await must(db.from("clients").insert({ firm_id: firm.id, name: c.f.client }).select("id").single());
    for (const year of c.priorEngagement ? [2025, 2026] : [2026]) {
      const engagement = await must(db.from("engagements").insert({ client_id: client.id, reporting_year: year, ...settings(year, c.f) }).select("id").single());
      await check(
        db.from("engagement_members").insert([
          { engagement_id: engagement.id, user_id: c.manager, role: "manager" },
          ...c.others.map((o) => ({ engagement_id: engagement.id, user_id: o.id, role: o.role })),
        ]),
      );
      if (year !== 2025) continue;
      await check(
        db.from("engagements").update({ status: "completed", completed_at: new Date().toISOString(), completed_by: c.manager, closing: c.f.prior }).eq("id", engagement.id),
      );
      if (c.carryMapping) {
        await check(
          db.from("account_maps").insert(
            Object.entries(c.f.accountMap).map(([account, m]) => ({
              client_id: client.id,
              account,
              statement_line: m.lineItem,
              component: m.component ?? null,
              source: "manual",
              confirmed_by: c.manager,
            })),
          ),
        );
      }
    }
    added.push(c.f.client);
  }

  if (!added.length) {
    console.log(`"${FIRM}" already has every demo client; nothing to do.`);
    return;
  }
  console.log(`${existing.length ? "Added to" : "Seeded"} "${FIRM}": ${added.join(", ")}. Users: carol@demo.test (firm admin), alice@demo.test, bob@demo.test.`);
  console.log("Harbour Trading Ltd: Alice manages. Bayside Co: Bob manages, Alice prepares. FY2025 completed, FY2026 open.");
  console.log("Meridian Group plc (group): Alice manages, Bob prepares. FY2025 completed, FY2026 open.");
  console.log("Northwind Foods Ltd (first year): Bob manages, Alice reviews. FY2026 open; upload last year's audited TB and statements.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
