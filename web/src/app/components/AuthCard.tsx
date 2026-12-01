import Link from "next/link";
import { english } from "./forms";
import { BrandMark, buttonClass, inputClass } from "./ui";

/** A centred card on the off-white canvas, for signing in and passwords. */
export function AuthCard({ title, children, footer }: { title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center px-4 pt-16 pb-10">
      <Link
        href="/"
        className="mb-6 flex items-center gap-2.5 rounded-sm text-lg font-semibold tracking-tight text-navy-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-600 focus-visible:ring-offset-2"
      >
        <BrandMark inverse className="h-8 w-8" />
        Audit Workbench
      </Link>
      <div className="w-full max-w-sm rounded-lg border border-slate-200 border-t-4 border-t-navy-800 bg-white p-7 shadow-[0_1px_3px_rgba(15,31,53,0.08),0_8px_24px_rgba(15,31,53,0.06)]">
        <h1 className="text-xl font-semibold text-navy-950">{title}</h1>
        <div className="mt-5">{children}</div>
        {footer && <div className="mt-5 space-y-1 border-t border-slate-200 pt-4 text-sm text-slate-700">{footer}</div>}
      </div>
    </main>
  );
}

/** For the sign-in pages, which are client components (the validation messages are set in the browser). */
export function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...input } = props;
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input {...english} {...input} className={`${inputClass} py-2`} />
    </label>
  );
}

export function Submit({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy} className={`${buttonClass} w-full py-2`}>
      {busy ? "Please wait…" : children}
    </button>
  );
}

export function Message({ kind, children }: { kind: "error" | "info"; children: React.ReactNode }) {
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${kind === "error" ? "border-red-300 bg-red-50 text-red-900" : "border-emerald-300 bg-emerald-50 text-emerald-900"}`}>
      {children}
    </p>
  );
}

export const notConfigured = "Sign-in isn't configured on this deployment yet.";
