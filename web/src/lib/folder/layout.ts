// Where each engine slot and side file lives in an engagement folder. The layout is described for
// the auditor in .claude/skills/audit-start/references/engagement-folder.md; keep the two in step.
import type { SlotId } from "@/lib/engine";

/** Every slot the folder holds, relative to the engagement folder. `journals` is a directory. */
export const SLOT_PATHS: Record<SlotId, string> = {
  currentTb: "shared/current-tb.xlsx",
  journals: "shared/journals",
  clientStatements: "shared/client-statements.docx",
  priorYearTb: "shared/prior-year-tb.xlsx",
  priorYearStatements: "shared/prior-year-statements.docx",
  agedListing: "revenue/trade-receivables/aged-listing.xlsx",
  arSchedule: "revenue/trade-receivables/schedule.xlsx",
  provisionMatrix: "revenue/trade-receivables/provision-matrix.xlsx",
  revenueSchedule: "revenue/revenue/schedule.xlsx",
  additional: "shared/additional",
};

/** Slots in the order the scan reports them. The prior-year files are required in a folder: there is no completed engagement to pull opening balances from. */
export const FOLDER_SLOTS: SlotId[] = ["currentTb", "journals", "clientStatements", "priorYearTb", "priorYearStatements", "agedListing", "arSchedule", "revenueSchedule", "provisionMatrix"];
export const PRIOR_SLOTS = ["priorYearTb", "priorYearStatements"] as const;

/** Side files: written only after the auditor confirms. */
export const SIDE_FILES = {
  engagement: "engagement.md",
  accountMap: "shared/account-map.json",
  confirmations: "revenue/trade-receivables/confirmations.json",
  dispositions: "dispositions.json",
  adjustments: "adjustments.json",
} as const;
export const COLUMN_MAP_FILE = "column-map.json";

/** The column-map.json that holds a slot's column mapping, and the key it is stored under. */
export function columnMapLocation(slot: SlotId): { file: string; key: string } {
  const p = SLOT_PATHS[slot];
  if (slot === "journals") return { file: `shared/${COLUMN_MAP_FILE}`, key: "journals" };
  const dir = p.slice(0, p.lastIndexOf("/"));
  return { file: `${dir}/${COLUMN_MAP_FILE}`, key: p.slice(p.lastIndexOf("/") + 1) };
}

/** Folders whose files the scan checks for unexpected names. */
export const FILE_FOLDERS = ["shared", "shared/journals", "revenue/trade-receivables", "revenue/revenue", "revenue/impairment-loss"];

/** The cycles the folder holds, with the agent and line-item skills that judge them. */
export const CYCLES = [
  {
    id: "revenue",
    name: "Revenue cycle",
    agent: "revenue-cycle",
    lineItems: [
      { name: "Trade receivables", folder: "revenue/trade-receivables", skill: "trade-receivables", slots: ["agedListing", "arSchedule", "provisionMatrix"] as SlotId[] },
      { name: "Revenue", folder: "revenue/revenue", skill: "revenue", slots: ["revenueSchedule"] as SlotId[] },
      { name: "Impairment losses on trade receivables", folder: "revenue/impairment-loss", skill: "impairment-loss", slots: [] as SlotId[] },
    ],
  },
];

export const RUNS_DIR = "runs";
export const DRAFTS_DIR = "drafts";
export const STATUS_PAGE = "status.html";
