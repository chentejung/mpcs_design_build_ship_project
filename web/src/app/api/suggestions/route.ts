import { handleSuggest } from "@/lib/suggest/handleSuggest";
import { claudeSuggest } from "@/lib/suggest/claude";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Suggestions for a whole file's headers or trial balance can take a while. */
export const maxDuration = 120;

export async function POST(request: Request) {
  const supabase = await createClient();
  if (!supabase) return Response.json({ error: "Sign-in isn't configured on this server." }, { status: 503 });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return Response.json({ error: "Sign in to ask for suggestions." }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: "AI suggestions aren't configured; map by hand." }, { status: 503 });
  // The cache holds the model's answers, so only the server writes it (migration 0011).
  const admin = createAdminClient();
  return handleSuggest(request, {
    model: claudeSuggest,
    canPrepare: async (engagementId) => {
      const { data } = await supabase.rpc("can_prepare", { p_engagement_id: engagementId });
      return data === true;
    },
    claimModelCall: async () => {
      const { data, error } = await supabase.rpc("claim_suggestion_call");
      if (error) console.error("rate limit check failed", error);
      return data === true;
    },
    cache: {
      get: async (engagementId, key) => {
        const { data } = await supabase.from("suggestions").select("answer").eq("engagement_id", engagementId).eq("question_key", key).maybeSingle();
        return data?.answer ?? null;
      },
      set: async (engagementId, key, answer) => {
        // Another request may have stored the same answer first; either copy will do.
        await admin?.from("suggestions").upsert({ engagement_id: engagementId, question_key: key, answer }, { ignoreDuplicates: true });
      },
    },
  });
}
