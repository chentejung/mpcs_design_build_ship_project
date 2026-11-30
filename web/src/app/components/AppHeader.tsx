import Link from "next/link";
import { AccountBar } from "./AccountBar";
import { createClient } from "@/lib/supabase/server";
import { currentAuditor } from "@/lib/platform/currentAuditor";

/** Top bar on every signed-in page: home link, the firm admin page for admins, and who is signed in. */
export async function AppHeader() {
  const supabase = await createClient();
  const me = supabase ? await currentAuditor(supabase) : null;
  return (
    <header className="border-b border-slate-200">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
        <nav className="flex items-center gap-5 text-sm">
          <Link href="/" className="text-base font-semibold">
            Audit Workbench
          </Link>
          <Link href="/" className="rounded-sm text-slate-700 underline-offset-4 hover:text-slate-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
            My engagements
          </Link>
          {me?.isFirmAdmin && (
            <Link href="/admin" className="rounded-sm text-slate-700 underline-offset-4 hover:text-slate-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
              Firm admin
            </Link>
          )}
        </nav>
        <AccountBar />
      </div>
    </header>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl px-6 py-8">{children}</main>
    </>
  );
}
