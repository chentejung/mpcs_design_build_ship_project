/**
 * Seeds the fair demo: one firm, Carol (firm admin), Alice and Bob, and two clients, each with a
 * completed FY2025 engagement and an open FY2026 engagement.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… DEMO_PASSWORD=… npm run seed:demo
 *
 * Safe to re-run: it stops if the demo firm already exists.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const password = process.env.DEMO_PASSWORD;
if (!url || !secret || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and DEMO_PASSWORD.");
  process.exit(1);
}
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const FIRM = "Demo Audit LLP";

const settings = (year: number) => ({
  period_start: `${year}-01-01`,
  year_end: `${year}-12-31`,
  framework: "IFRS",
  currency: "GBP",
  presentation_unit: 1,
  performance_materiality: 15000,
  clearly_trivial: 750,
  fluctuation_percent: 10,
  fluctuation_amount: 10000,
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

async function main() {
  const existing = await must(db.from("firms").select("id").eq("name", FIRM));
  if (existing.length) {
    console.log(`"${FIRM}" already exists; nothing to do.`);
    return;
  }
  const firm = await must(db.from("firms").insert({ name: FIRM }).select("id").single());

  const people = { carol: "Carol Admin", alice: "Alice Tan", bob: "Bob Lee" } as const;
  const ids: Record<keyof typeof people, string> = { carol: "", alice: "", bob: "" };
  for (const [key, fullName] of Object.entries(people) as [keyof typeof people, string][]) {
    const { data, error } = await db.auth.admin.createUser({
      email: `${key}@demo.test`,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, employee_id: `DEMO-${key.toUpperCase()}` },
    });
    if (error) throw error;
    ids[key] = data.user.id;
    await check(db.from("profiles").update({ firm_id: firm.id, is_firm_admin: key === "carol" }).eq("id", data.user.id));
  }

  const clients = [
    { name: "Harbour Trading Ltd", manager: ids.alice, others: [] as { id: string; role: string }[] },
    { name: "Bayside Co", manager: ids.bob, others: [{ id: ids.alice, role: "preparer" }] },
  ];
  for (const c of clients) {
    const client = await must(db.from("clients").insert({ firm_id: firm.id, name: c.name }).select("id").single());
    for (const year of [2025, 2026]) {
      const engagement = await must(
        db.from("engagements").insert({ client_id: client.id, reporting_year: year, ...settings(year) }).select("id").single(),
      );
      await check(
        db.from("engagement_members").insert([
          { engagement_id: engagement.id, user_id: c.manager, role: "manager" },
          ...c.others.map((o) => ({ engagement_id: engagement.id, user_id: o.id, role: o.role })),
        ]),
      );
      if (year === 2025) {
        await check(
          db.from("engagements").update({ status: "completed", completed_at: new Date().toISOString(), completed_by: c.manager }).eq("id", engagement.id),
        );
      }
    }
  }

  console.log(`Seeded "${FIRM}": carol@demo.test (firm admin), alice@demo.test, bob@demo.test.`);
  console.log("Harbour Trading Ltd: Alice manages. Bayside Co: Bob manages, Alice prepares. FY2025 completed, FY2026 open.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
