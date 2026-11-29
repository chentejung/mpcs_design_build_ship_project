import { Card } from "@/app/components/ui";

export function Locked({ what }: { what: string }) {
  return (
    <Card>
      <p className="text-sm text-slate-600">This step unlocks when {what} is done.</p>
    </Card>
  );
}
