/** Small shared building blocks for the signed-in pages. */

export function Card({ title, children, actions }: { title?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 p-5">
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = "slate", children }: { tone?: "slate" | "green" | "amber" | "red" | "blue"; children: React.ReactNode }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    green: "bg-emerald-50 text-emerald-800",
    amber: "bg-amber-50 text-amber-800",
    red: "bg-red-50 text-red-800",
    blue: "bg-blue-50 text-blue-800",
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function Notice({ kind, children }: { kind: "error" | "info" | "warn"; children: React.ReactNode }) {
  const style = { error: "bg-red-50 text-red-800", info: "bg-emerald-50 text-emerald-800", warn: "bg-amber-50 text-amber-900" }[kind];
  return <p className={`rounded-md p-2 text-sm ${style}`}>{children}</p>;
}

export const inputClass = "rounded-md border border-slate-300 px-2 py-1.5 text-sm disabled:bg-slate-50 disabled:text-slate-500";
export const buttonClass = "rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50";
export const secondaryButtonClass = "rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50";

export function LabeledInput(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const { label, hint, ...input } = props;
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input {...input} className={inputClass} />
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function money(n: number | null | undefined, unit = 1) {
  if (n === null || n === undefined) return "—";
  const v = unit === 1000 ? n / 1000 : n;
  return v.toLocaleString("en-GB", { minimumFractionDigits: unit === 1 ? 2 : 0, maximumFractionDigits: unit === 1 ? 2 : 0 });
}
