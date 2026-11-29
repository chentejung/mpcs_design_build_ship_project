import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { anonClient, auditor, firm, serviceClient, type Auditor } from "@/test-support/db";
import { currentAuditor } from "./currentAuditor";
import { handleInvite } from "./handleInvite";

const post = (body: unknown) =>
  new Request("http://localhost/api/invitations", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const inviteAs = (who: Auditor, body: unknown) =>
  handleInvite(post(body), { currentUser: () => currentAuditor(who.client), admin: serviceClient(), siteUrl: "http://127.0.0.1:3000" });

describe("inviting auditors", () => {
  let carol: Auditor, bob: Auditor;

  beforeAll(async () => {
    const firmId = await firm();
    carol = await auditor(firmId, "Carol", { firmAdmin: true });
    bob = await auditor(firmId, "Bob");
  });

  it("lets the firm admin invite an auditor, who joins the admin's firm", async () => {
    const email = `dan-${randomUUID().slice(0, 8)}@example.test`;

    const res = await inviteAs(carol, { email, fullName: "Dan Ng", employeeId: "E-1042" });
    const { data } = await carol.client.from("profiles").select("full_name, employee_id, is_firm_admin").eq("employee_id", "E-1042");

    expect(res.status).toBe(201);
    expect(data).toEqual([{ full_name: "Dan Ng", employee_id: "E-1042", is_firm_admin: false }]);
  });

  it("refuses invitations from an auditor who isn't a firm admin", async () => {
    const res = await inviteAs(bob, { email: `eve-${randomUUID().slice(0, 8)}@example.test`, fullName: "Eve", employeeId: "E-7" });

    expect(res.status).toBe(403);
  });

  it("refuses an invitation without an email or employee ID", async () => {
    const res = await inviteAs(carol, { email: "not-an-email", fullName: "Frank", employeeId: "" });

    expect(res.status).toBe(400);
  });

  it("refuses an invitation to an email that already has an account", async () => {
    const res = await inviteAs(carol, { email: bob.email, fullName: "Bob again", employeeId: "E-Bob2" });

    expect(res.status).toBe(409);
  });

  it("refuses to re-invite another firm's pending invitee, who stays in their firm", async () => {
    const email = `gina-${randomUUID().slice(0, 8)}@example.test`;
    await inviteAs(carol, { email, fullName: "Gina", employeeId: "E-G1" });
    const otherAdmin = await auditor(await firm("Other firm"), "Olga", { firmAdmin: true });

    const res = await inviteAs(otherAdmin, { email, fullName: "Gina", employeeId: "E-G2" });
    const { data } = await carol.client.from("profiles").select("employee_id").eq("employee_id", "E-G1");

    expect(res.status).toBe(409);
    expect(data).toEqual([{ employee_id: "E-G1" }]);
  });

  it("doesn't let anyone sign up without an invitation", async () => {
    const { error } = await anonClient().auth.signUp({
      email: `walk-in-${randomUUID().slice(0, 8)}@example.test`,
      password: "Correct-horse-42",
      options: { data: { full_name: "Walk In", employee_id: "E-0" } },
    });

    expect(error).not.toBeNull();
  });
});
