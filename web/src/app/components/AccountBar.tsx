"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Profile = { full_name: string; employee_id: string; email: string };

/** Shows who is signed in (name and employee ID) with a log-out button. */
export function AccountBar() {
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const { data: row } = await supabase.from("profiles").select("full_name, employee_id").eq("id", data.user.id).single();
      setProfile({ full_name: row?.full_name ?? "", employee_id: row?.employee_id ?? "", email: data.user.email ?? "" });
    })();
  }, []);

  async function logOut() {
    await createClient()?.auth.signOut();
    // Full navigation so no signed-in page stays in the client router cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload resets the router cache after sign-in state changes
    window.location.assign("/login");
  }

  if (!profile) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-navy-100">
        <span className="font-medium text-white">{profile.full_name || profile.email}</span> · Employee ID {profile.employee_id}
      </span>
      <button
        type="button"
        onClick={logOut}
        className="inline-flex items-center rounded-md border border-navy-500 bg-transparent px-3 py-1.5 text-sm font-medium text-white transition-colors hover:border-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy-900"
      >
        Log out
      </button>
    </div>
  );
}
