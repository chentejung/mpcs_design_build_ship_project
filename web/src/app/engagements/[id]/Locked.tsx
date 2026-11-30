import Link from "next/link";
import { Card, secondaryButtonClass } from "@/app/components/ui";

/** Shown on a step whose earlier steps aren't done yet, with the way back to the one that needs work. */
export function Locked({ what, href, label }: { what: string; href?: string; label?: string }) {
  return (
    <Card tone="muted" title="This step is locked">
      <p className="text-sm text-slate-700">It unlocks when {what} is done and confirmed.</p>
      {href && (
        <Link className={`${secondaryButtonClass} mt-3`} href={href}>
          <span aria-hidden="true">←</span> {label ?? "Go back"}
        </Link>
      )}
    </Card>
  );
}
