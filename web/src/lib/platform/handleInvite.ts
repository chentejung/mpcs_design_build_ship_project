import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentAuditor } from "./currentAuditor";

export type InviteDeps = {
  currentUser: () => Promise<CurrentAuditor | null>;
  /** Service-role client: the only way to create an account, since public sign-up is off. */
  admin: SupabaseClient;
  /** Where the invitation link lands to set a password. */
  siteUrl: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** POST /api/invitations: a firm admin invites an auditor into their own firm. */
export async function handleInvite(request: Request, deps: InviteDeps): Promise<Response> {
  const caller = await deps.currentUser();
  if (!caller) return Response.json({ error: "Sign in to invite auditors." }, { status: 401 });
  if (!caller.isFirmAdmin || !caller.firmId) {
    return Response.json({ error: "Only the firm admin can invite auditors." }, { status: 403 });
  }

  let email: string, fullName: string, employeeId: string;
  try {
    const body = await request.json();
    email = String(body?.email ?? "").trim().toLowerCase();
    fullName = String(body?.fullName ?? "").trim();
    employeeId = String(body?.employeeId ?? "").trim();
  } catch {
    return Response.json({ error: "Expected { email, fullName, employeeId }." }, { status: 400 });
  }
  if (!EMAIL.test(email) || !employeeId) {
    return Response.json({ error: "An invitation needs a valid email and an employee ID." }, { status: 400 });
  }

  // Someone already invited by another firm stays there: re-inviting would move them across firms.
  const { data: existing, error: lookupError } = await deps.admin.rpc("invitee_firm", { p_email: email });
  if (lookupError) throw lookupError;
  const prior = (existing as { user_id: string; firm_id: string | null }[] | null)?.[0];
  if (prior && prior.firm_id && prior.firm_id !== caller.firmId) {
    return Response.json({ error: "That email already has an account." }, { status: 409 });
  }

  const { data, error } = await deps.admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName, employee_id: employeeId },
    redirectTo: `${deps.siteUrl}/auth/confirm?next=/update-password`,
  });
  if (error) {
    if (error.code === "email_exists" || error.status === 422) {
      return Response.json({ error: "That email already has an account." }, { status: 409 });
    }
    throw error;
  }

  // Assign the firm only to a profile that has none (or is already this firm's).
  const { data: joined, error: profileError } = await deps.admin
    .from("profiles")
    .update({ firm_id: caller.firmId })
    .eq("id", data.user.id)
    .or(`firm_id.is.null,firm_id.eq.${caller.firmId}`)
    .select("id");
  if (profileError) throw profileError;
  if (!joined?.length) return Response.json({ error: "That email already has an account." }, { status: 409 });
  return Response.json({ invited: email }, { status: 201 });
}
