import Link from "next/link";
import { AccountBar } from "./AccountBar";
import { BrandMark } from "./ui";
import { createClient } from "@/lib/supabase/server";
import { currentAuditor } from "@/lib/platform/currentAuditor";

const navLink =
  "rounded-sm px-1 py-0.5 text-navy-100 underline-offset-4 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy-900";

/** Top bar on every signed-in page: home link, the firm admin page for admins, and who is signed in. */
export async function AppHeader() {
  const supabase = await createClient();
  const me = supabase ? await currentAuditor(supabase) : null;
  return (
    <header className="border-b border-navy-950 bg-navy-900 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
        <nav aria-label="Main" className="flex items-center gap-6 text-sm">
          <Link href="/" className="flex items-center gap-2.5 rounded-sm text-base font-semibold tracking-tight text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy-900">
            <BrandMark />
            Audit Workbench
          </Link>
          <span aria-hidden="true" className="h-5 w-px bg-navy-700" />
          <Link href="/" className={navLink}>
            My Engagements
          </Link>
          {me?.isFirmAdmin && (
            <Link href="/admin" className={navLink}>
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
