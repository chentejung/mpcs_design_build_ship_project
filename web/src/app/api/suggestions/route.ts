import { handleSuggest } from "@/lib/suggest/handleSuggest";
import { claudeSuggest } from "@/lib/suggest/claude";
import { createClient } from "@/lib/supabase/server";

/** Suggestions for a whole file's headers or trial balance can take a while. */
export const maxDuration = 120;

export async function POST(request: Request) {
  const supabase = await createClient();
  if (!supabase) return Response.json({ error: "Sign-in isn't configured on this server." }, { status: 503 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: "AI suggestions aren't configured; map by hand." }, { status: 503 });
  return handleSuggest(request, {
    model: claudeSuggest,
    canPrepare: async (engagementId) => {
      const { data } = await supabase.rpc("can_prepare", { p_engagement_id: engagementId });
      return data === true;
    },
  });
}
