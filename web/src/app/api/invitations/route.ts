import { handleInvite } from "@/lib/platform/handleInvite";
import { currentAuditor } from "@/lib/platform/currentAuditor";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) return Response.json({ error: "Invitations aren't configured on this server." }, { status: 503 });
  try {
    return await handleInvite(request, {
      currentUser: () => currentAuditor(supabase),
      admin,
      siteUrl: new URL(request.url).origin,
    });
  } catch (err) {
    console.error("invitation failed", err);
    return Response.json({ error: "The invitation couldn't be sent. Try again shortly." }, { status: 502 });
  }
}
