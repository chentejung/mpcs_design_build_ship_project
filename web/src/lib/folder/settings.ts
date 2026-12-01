// engagement.md: "- Key: value" lines holding the engagement's settings.
import type { EngagementSettings } from "@/lib/engine";

export type EngagementMeta = { client: string; framework: string | null };

export type ParsedEngagement = {
  meta: EngagementMeta;
  /** Null when a required setting is missing or unreadable (see problems). */
  settings: EngagementSettings | null;
  problems: string[];
};

/** Defaults for the settings engagement.md may leave out. The fluctuation amount defaults to performance materiality. */
export const SETTING_DEFAULTS = { presentationUnit: 1 as const, fluctuationPercent: 10 };

const number = (v: string | undefined) => {
  if (v == null) return undefined;
  const m = v.replace(/[,\s]/g, "").match(/^-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};

function unit(v: string | undefined): 1 | 1000 | undefined | null {
  if (v == null) return undefined;
  const s = v.trim().toLowerCase();
  if (/^(1|units?|whole( currency)? units?|currency units?)\b/.test(s)) return 1;
  if (/^(1,?000|thousands?|k)\b/.test(s)) return 1000;
  return null;
}

export function parseEngagementMd(text: string, fallbackClient: string): ParsedEngagement {
  const kv: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*[-*]\s*([^:]+):\s*(.+?)\s*$/);
    if (m) kv[m[1].trim().toLowerCase()] = m[2].trim();
  }
  const problems: string[] = [];
  const date = (k: string, label: string) => {
    const v = kv[k]?.slice(0, 10);
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) problems.push(`${label} must be a date like ${k === "year-end" ? "2026-12-31" : "2026-01-01"}.`);
    return v ?? "";
  };
  const yearEnd = date("year-end", "Year-end");
  const periodStart = date("period start", "Period start");
  const pm = number(kv["performance materiality"]);
  const ct = number(kv["clearly trivial"]);
  if (pm == null || Number.isNaN(pm)) problems.push("Performance materiality must be a number.");
  if (ct == null || Number.isNaN(ct)) problems.push("Clearly trivial must be a number.");
  const u = unit(kv["presentation unit"]);
  if (u === null) problems.push('Presentation unit must be 1 (whole currency units) or 1000 (thousands).');
  const fp = number(kv["fluctuation percent"]) ?? SETTING_DEFAULTS.fluctuationPercent;
  const fa = number(kv["fluctuation amount"]) ?? pm;
  if (Number.isNaN(fp) || Number.isNaN(fa)) problems.push("Fluctuation percent and amount must be numbers.");

  const meta = { client: kv["client"] ?? fallbackClient, framework: kv["framework"] ?? null };
  if (problems.length) return { meta, settings: null, problems };
  return {
    meta,
    settings: {
      periodStart,
      yearEnd,
      presentationUnit: u ?? SETTING_DEFAULTS.presentationUnit,
      performanceMateriality: pm!,
      clearlyTrivial: ct!,
      fluctuationPercent: fp,
      fluctuationAmount: fa!,
      // A group engagement: the statements are titled "Consolidated statement of …".
      ...(/^(yes|true|y|1)\b/i.test(kv["group"] ?? "") ? { group: true } : {}),
    },
    problems: [],
  };
}

export function renderEngagementMd(meta: EngagementMeta, s: EngagementSettings): string {
  return [
    "# Engagement",
    "",
    `- Client: ${meta.client}`,
    `- Year-end: ${s.yearEnd}`,
    `- Period start: ${s.periodStart}`,
    `- Framework: ${meta.framework ?? "IAS 1"}`,
    `- Presentation unit: ${s.presentationUnit}`,
    `- Performance materiality: ${s.performanceMateriality}`,
    `- Clearly trivial: ${s.clearlyTrivial}`,
    `- Fluctuation percent: ${s.fluctuationPercent}`,
    `- Fluctuation amount: ${s.fluctuationAmount}`,
    ...(s.group ? ["- Group: yes"] : []),
    "",
  ].join("\n");
}
