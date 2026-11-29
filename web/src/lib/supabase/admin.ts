import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./config";

/** Service-role client for the server only (invitations). Bypasses row-level security: never expose it. */
export function createAdminClient(): SupabaseClient | null {
  const config = supabaseConfig();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!config || !secret) return null;
  return createClient(config.url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
