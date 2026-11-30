import Link from "next/link";
import { english } from "./forms";
import { buttonClass, inputClass } from "./ui";

export function AuthCard({ title, children, footer }: { title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="mx-auto mt-16 w-full max-w-sm rounded-xl border border-slate-300 bg-white p-6 shadow-sm">
      <Link href="/" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
        Audit Workbench
      </Link>
      <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      <div className="mt-5">{children}</div>
      {footer && <div className="mt-5 space-y-1 text-sm text-slate-700">{footer}</div>}
    </div>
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
