// What an engagement folder still needs before a run: missing files, file problems, column matches,
// account mappings and journal lines to classify, as one JSON report for the orchestrator.
import fs from "node:fs";
import path from "node:path";
import { listUnclassifiedLines, matchColumns, suggestAccountMapping, type AccountSuggestion, type SlotId, type UnclassifiedLine } from "@/lib/engine";
import { columnMapLocation, COLUMN_MAP_FILE, CYCLES, FILE_FOLDERS, SIDE_FILES, SLOT_PATHS } from "./layout";
import { readFolder, slotStatus, type FolderProblem } from "./read";
import { examineFolder, readRun, runIds } from "./run";

export type PendingAccount = {
  account: string;
  name: string;
  /** Which trial balance the account is on. */
  on: "current" | "prior" | "both";
  /** The rule-based suggestion, when a rule places it (TB "Line item" column or the account name). */
  suggestion: Pick<AccountSuggestion, "lineItem" | "component" | "rule"> | null;
};

export type ColumnProposal = {
  slot: SlotId;
  file: string;
  /** Where to save it once the auditor confirms: the folder's column-map.json, under this key. */
  columnMapFile: string;
  key: string;
  /** Template field → the client's header, ready to save. */
  proposed: Record<string, string>;
  unmatchedHeaders: string[];
  missingFields: string[];
};

export type ScanResult = {
  engagement: string;
  client: string;
  framework: string | null;
  settings: ReturnType<typeof readFolder>["settings"];
  settingsProblems: string[];
  sideFileProblems: FolderProblem[];
  slots: Awaited<ReturnType<typeof slotStatus>>;
  missing: string[];
  unexpectedFiles: string[];
  columnProposals: ColumnProposal[];
  accountMapping: { confirmed: number; pending: PendingAccount[]; unconfirmedInFile: string[] };
  classification: {
    /** "waiting" until the trial balance, journals and account mapping are ready. */
    status: "waiting" | "listed";
    pending: UnclassifiedLine[];
    deferred: UnclassifiedLine[];
    confirmed: number;
    /** Line ids in confirmations.json that no longer match a line the rules can't place. */
    stale: string[];
    problems: string[];
  };
  cycles: { id: string; name: string; agent: string; lineItems: { name: string; folder: string; skill: string; files: string[] }[] }[];
  lastRun: { runId: string; outcome: string; unchanged: boolean } | null;
  /** True when a run would not be refused. */
  ready: boolean;
  /** Every problem a run would be refused for (empty when ready). */
  refusal: FolderProblem[];
};

const SIDE_NAMES = new Set([COLUMN_MAP_FILE, path.basename(SIDE_FILES.accountMap), path.basename(SIDE_FILES.confirmations)]);

export async function scanFolder(dirArg: string): Promise<ScanResult> {
  const state = readFolder(dirArg);
  const dir = state.dir;
  const slots = await slotStatus(state);

  // Files in the folder that are not a template file.
  const known = new Set(Object.values(SLOT_PATHS));
  const unexpectedFiles: string[] = [];
  for (const folder of FILE_FOLDERS) {
    const abs = path.join(dir, folder);
    if (!fs.existsSync(abs)) continue;
    for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = `${folder}/${d.name}`;
      if (!d.isFile() || d.name.startsWith(".")) continue;
      if (folder === SLOT_PATHS.journals ? !d.name.toLowerCase().endsWith(".xlsx") : !known.has(rel) && !SIDE_NAMES.has(d.name)) unexpectedFiles.push(rel);
    }
  }

  // Column proposals for files whose headers do not fit their template.
  const columnProposals: ColumnProposal[] = [];
  for (const s of slots) {
    const file = state.files[s.slot]?.[0];
    if (!file || !s.problems.some((p) => p.code === "template")) continue;
    const m = matchColumns(s.slot, file);
    if (m.problems.some((p) => p.code === "unreadable-file")) continue;
    const { file: columnMapFile, key } = columnMapLocation(s.slot);
    const confirmed = Object.fromEntries(Object.entries(state.columnMaps[s.slot] ?? {}).map(([h, f]) => [f, h]));
    const proposed = { ...Object.fromEntries(Object.entries(m.columnMap).map(([h, f]) => [f, h])), ...confirmed };
    columnProposals.push({
      slot: s.slot,
      file: file.name,
      columnMapFile,
      key,
      proposed,
      unmatchedHeaders: m.unmatched.map((u) => u.header).filter((h) => !Object.values(proposed).includes(h)),
      missingFields: m.missingFields.map((f) => f.field).filter((f) => !(f in proposed)),
    });
  }

  // Account mapping: every account on either trial balance needs a confirmed line item.
  const fileOk = (slot: SlotId) => slots.find((s) => s.slot === slot)!.problems.length === 0 && state.files[slot];
  const pending = new Map<string, PendingAccount>();
  for (const [slot, on] of [["currentTb", "current"], ["priorYearTb", "prior"]] as const) {
    if (!fileOk(slot)) continue;
    const { suggestions, unmapped } = suggestAccountMapping(state.files[slot]![0], { columnMap: state.columnMaps[slot] });
    const add = (account: string, name: string, suggestion: PendingAccount["suggestion"]) => {
      if (state.accountMap[account]) return;
      const seen = pending.get(account);
      if (seen) seen.on = seen.on === on ? on : "both";
      else pending.set(account, { account, name, on, suggestion });
    };
    for (const sg of suggestions) add(sg.account, sg.name, { lineItem: sg.lineItem, ...(sg.component ? { component: sg.component } : {}), rule: sg.rule });
    for (const u of unmapped) add(u.account, u.name, null);
  }

  // Journal lines the rules can't place, once the current TB's accounts are all confirmed.
  const classification: ScanResult["classification"] = { status: "waiting", pending: [], deferred: [], confirmed: 0, stale: [], problems: [] };
  const currentPending = [...pending.values()].some((p) => p.on !== "prior");
  if (fileOk("currentTb") && fileOk("journals") && !currentPending) {
    const listed = listUnclassifiedLines({ journals: state.files.journals!, currentTb: state.files.currentTb![0], columnMaps: state.columnMaps, accountMap: state.accountMap });
    classification.status = "listed";
    classification.problems = listed.problems.map((p) => p.message);
    for (const l of listed.lines) {
      const c = state.classifications[l.id];
      if (!c) classification.pending.push(l);
      else if (c.category === "deferred") classification.deferred.push(l);
      else classification.confirmed += 1;
    }
    const ids = new Set(listed.lines.map((l) => l.id));
    classification.stale = Object.keys(state.classifications).filter((id) => !ids.has(id));
  }

  // The last run, and whether anything a run reads has changed since.
  let lastRun: ScanResult["lastRun"] = null;
  if (runIds(dir).length) {
    const last = await readRun(dir);
    lastRun = { runId: last.runId, outcome: last.result.outcome, unchanged: last.inputsHash === state.inputsHash };
  }

  const preview = await examineFolder(dir);
  const refusal = preview.result.outcome === "refused" ? preview.result.problems : [];

  return {
    engagement: dir,
    client: state.meta.client,
    framework: state.meta.framework,
    settings: state.settings,
    settingsProblems: state.settingsProblems,
    sideFileProblems: state.sideFileProblems,
    slots,
    missing: slots.flatMap((s) => s.problems.filter((p) => p.code === "missing-file").map(() => s.path)),
    unexpectedFiles,
    columnProposals,
    accountMapping: { confirmed: Object.keys(state.accountMap).length, pending: [...pending.values()], unconfirmedInFile: state.unconfirmedAccounts },
    classification,
    cycles: CYCLES.map((c) => ({
      id: c.id,
      name: c.name,
      agent: c.agent,
      lineItems: c.lineItems.map((li) => ({ name: li.name, folder: li.folder, skill: li.skill, files: li.slots.map((s) => SLOT_PATHS[s]) })),
    })),
    lastRun,
    ready: refusal.length === 0,
    refusal,
  };
}
