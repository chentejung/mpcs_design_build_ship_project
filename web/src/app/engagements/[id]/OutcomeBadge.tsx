import { Badge } from "@/app/components/ui";

export function OutcomeBadge({ outcome }: { outcome: string }) {
  if (outcome === "statements-examined") return <Badge tone="green">Statements examined</Badge>;
  if (outcome === "stopped") return <Badge tone="red">Stopped</Badge>;
  return <Badge tone="amber">Refused</Badge>;
}
