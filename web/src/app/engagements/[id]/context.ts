import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getEngagement } from "@/lib/platform/engagements";

/** The signed-in auditor's view of one engagement; 404 when row-level security hides it. */
export const loadEngagement = cache(async (id: string) => {
  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const engagement = await getEngagement(supabase, id, auth.user.id);
  if (!engagement) notFound();
  const canPrepare = engagement.status === "open" && (engagement.myRole === "manager" || engagement.myRole === "preparer");
  const isManager = engagement.myRole === "manager";
  return { supabase, me: auth.user.id, engagement, canPrepare, isManager };
});
