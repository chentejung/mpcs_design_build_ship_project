// Reads an engagement folder (files, engagement.md and the side files) into the engine's input.
// Every problem is named, never thrown.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildPriorFromFiles,
  checkFile,
  SLOT_TEMPLATES,
  type AccountMap,
  type Classifications,
  type ColumnMaps,
  type EngagementFiles,
  type EngagementInput,
  type EngagementSettings,
  type LineCategory,
  type PriorYear,
  type ProblemCode,
  type SlotId,
  type TradeReceivablesComponent,
  type UploadedFile,
} from "@/lib/engine";
import { columnMapLocation, FOLDER_SLOTS, PRIOR_SLOTS, SIDE_FILES, SLOT_PATHS } from "./layout";
import { parseEngagementMd, type EngagementMeta } from "./settings";

/** A problem with the folder: an engine problem, or a side file that cannot be read. */
export type FolderProblem = { slot?: SlotId; file?: string; code: ProblemCode | "side-file"; message: string };

/** A file a run read, by slot, with its content hash (the folder's "file version"). */
export type FolderFile = { slot: SlotId; path: string; sha256: string };

export type FolderState = {
  dir: string;
  meta: EngagementMeta;
  settings: EngagementSettings | null;
  settingsProblems: string[];
  /** Files present, by slot (the journal export may hold several). Names are paths in the folder. */
  files: Partial<Record<SlotId, UploadedFile[]>>;
  used: FolderFile[];
  /** Engine direction: per slot, the client's header → the template field. */
  columnMaps: ColumnMaps;
  /** The confirmed account mapping (entries with "confirmed": true). */
  accountMap: AccountMap;
  /** Accounts in account-map.json the auditor has not confirmed. */
  unconfirmedAccounts: string[];
  classifications: Classifications;
  sideFileProblems: FolderProblem[];
  /** Hash of every file and side file a run reads: equal hashes mean nothing changed. */
  inputsHash: string;
};

const sha256 = (data: Uint8Array | string) => crypto.createHash("sha256").update(data).digest("hex");
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function requiredInFolder(slot: SlotId) {
  return SLOT_TEMPLATES[slot].required || (PRIOR_SLOTS as readonly SlotId[]).includes(slot);
}

function readFile(dir: string, rel: string): UploadedFile {
  return { name: rel, data: new Uint8Array(fs.readFileSync(path.join(dir, rel))) };
}

function slotFiles(dir: string, slot: SlotId): UploadedFile[] {
  const rel = SLOT_PATHS[slot];
  const abs = path.join(dir, rel);
  if (slot === "journals") {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return [];
    return fs
      .readdirSync(abs)
      .filter((n) => n.toLowerCase().endsWith(".xlsx") && !n.startsWith(".") && !n.startsWith("~$"))
      .sort()
      .map((n) => readFile(dir, `${rel}/${n}`));
  }
  return fs.existsSync(abs) && fs.statSync(abs).isFile() ? [readFile(dir, rel)] : [];
}

export function readFolder(dirArg: string): FolderState {
  const dir = path.resolve(dirArg);
  const sideFileProblems: FolderProblem[] = [];
  const hashed: [string, string][] = [];
  const side = (rel: string): unknown => {
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) return undefined;
    const text = fs.readFileSync(abs, "utf8");
    hashed.push([rel, sha256(text)]);
    try {
      return JSON.parse(text);
    } catch (e) {
      sideFileProblems.push({ file: rel, code: "side-file", message: `${rel} is not valid JSON (${(e as Error).message}).` });
      return undefined;
    }
  };

  // engagement.md
  const mdPath = path.join(dir, SIDE_FILES.engagement);
  let meta: EngagementMeta = { client: path.basename(dir), framework: null };
  let settings: EngagementSettings | null = null;
  let settingsProblems: string[] = [`${SIDE_FILES.engagement} is missing.`];
  if (fs.existsSync(mdPath)) {
    const text = fs.readFileSync(mdPath, "utf8");
    hashed.push([SIDE_FILES.engagement, sha256(text)]);
    ({ meta, settings, problems: settingsProblems } = parseEngagementMd(text, path.basename(dir)));
  }

  // Files by slot.
  const files: FolderState["files"] = {};
  const used: FolderFile[] = [];
  for (const slot of FOLDER_SLOTS) {
    const list = slotFiles(dir, slot);
    if (!list.length) continue;
    files[slot] = list;
    for (const f of list) {
      const h = sha256(f.data as Uint8Array);
      used.push({ slot, path: f.name, sha256: h });
      hashed.push([f.name, h]);
    }
  }

  // Column maps: per folder, keyed by file name ("journals" for the journal export), template field → client header.
  const columnMaps: ColumnMaps = {};
  const mapFiles = new Map<string, Record<string, unknown> | undefined>();
  const knownKeys = new Map<string, Set<string>>();
  for (const slot of FOLDER_SLOTS) {
    if (SLOT_TEMPLATES[slot].format !== "xlsx") continue;
    const { file, key } = columnMapLocation(slot);
    if (!knownKeys.has(file)) knownKeys.set(file, new Set());
    knownKeys.get(file)!.add(key);
    if (!mapFiles.has(file)) {
      const v = side(file);
      if (v !== undefined && !isObject(v)) sideFileProblems.push({ file, code: "side-file", message: `${file} must be an object keyed by file name.` });
      mapFiles.set(file, isObject(v) ? v : undefined);
    }
    const entry = mapFiles.get(file)?.[key];
    if (entry === undefined) continue;
    if (!isObject(entry) || !Object.values(entry).every((h) => typeof h === "string")) {
      sideFileProblems.push({ slot, file, code: "side-file", message: `${file}: "${key}" must map each template column to the client's header.` });
      continue;
    }
    columnMaps[slot] = Object.fromEntries(Object.entries(entry as Record<string, string>).map(([field, header]) => [header, field]));
  }
  for (const [file, obj] of mapFiles) {
    for (const k of Object.keys(obj ?? {})) {
      if (!knownKeys.get(file)!.has(k)) sideFileProblems.push({ file, code: "side-file", message: `${file}: "${k}" is not a file of this folder (expected ${[...knownKeys.get(file)!].join(", ")}).` });
    }
  }

  // Account mapping: only confirmed entries reach the engine.
  const accountMap: AccountMap = {};
  const unconfirmedAccounts: string[] = [];
  const am = side(SIDE_FILES.accountMap);
  if (am !== undefined) {
    if (!isObject(am) || !isObject(am.accounts)) sideFileProblems.push({ file: SIDE_FILES.accountMap, code: "side-file", message: `${SIDE_FILES.accountMap} must hold { "accounts": { "<account>": { "lineItem", "component", "confirmed" } } }.` });
    else {
      for (const [account, m] of Object.entries(am.accounts)) {
        if (!isObject(m) || typeof m.lineItem !== "string") {
          sideFileProblems.push({ file: SIDE_FILES.accountMap, code: "side-file", message: `${SIDE_FILES.accountMap}: account ${account} needs a "lineItem".` });
          continue;
        }
        if (m.confirmed !== true) {
          unconfirmedAccounts.push(account);
          continue;
        }
        accountMap[account] = { lineItem: m.lineItem, ...(typeof m.component === "string" ? { component: m.component as TradeReceivablesComponent } : {}) };
      }
    }
  }

  // Classifications: the auditor's category (or "deferred") for each journal line no rule places.
  const classifications: Classifications = {};
  const conf = side(SIDE_FILES.confirmations);
  if (conf !== undefined) {
    if (!isObject(conf) || !isObject(conf.lines)) sideFileProblems.push({ file: SIDE_FILES.confirmations, code: "side-file", message: `${SIDE_FILES.confirmations} must hold { "lines": { "<line id>": { "category" } } }.` });
    else {
      for (const [id, c] of Object.entries(conf.lines)) {
        if (!isObject(c) || typeof c.category !== "string") {
          sideFileProblems.push({ file: SIDE_FILES.confirmations, code: "side-file", message: `${SIDE_FILES.confirmations}: line ${id} needs a "category".` });
          continue;
        }
        const category = c.category as LineCategory | "deferred";
        const aiSuggested = typeof c.aiSuggested === "boolean" ? c.aiSuggested : category !== "deferred" && c.suggestion === category;
        classifications[id] = { category, ...(aiSuggested ? { aiSuggested } : {}) };
      }
    }
  }

  const inputsHash = sha256(JSON.stringify(hashed.sort(([a], [b]) => a.localeCompare(b))));
  return { dir, meta, settings, settingsProblems, files, used, columnMaps, accountMap, unconfirmedAccounts, classifications, sideFileProblems, inputsHash };
}

/** The engine's files from a folder state (this year's slots only). */
export function engineFiles(state: FolderState): EngagementFiles {
  const one = (slot: SlotId) => state.files[slot]?.[0];
  return {
    currentTb: one("currentTb"),
    journals: state.files.journals,
    agedListing: one("agedListing"),
    clientStatements: one("clientStatements"),
    arSchedule: one("arSchedule"),
    revenueSchedule: one("revenueSchedule"),
    provisionMatrix: one("provisionMatrix"),
  };
}

/** Per slot: whether its file is missing (when the folder requires it) and its problems against the schedule template. */
export async function slotStatus(state: FolderState) {
  const out: { slot: SlotId; label: string; path: string; required: boolean; files: string[]; problems: FolderProblem[] }[] = [];
  for (const slot of FOLDER_SLOTS) {
    const t = SLOT_TEMPLATES[slot];
    const list = state.files[slot] ?? [];
    const required = requiredInFolder(slot);
    const where = SLOT_PATHS[slot] + (slot === "journals" ? "/" : "");
    let problems: FolderProblem[] = [];
    if (!list.length) {
      if (required) problems = [{ slot, file: where, code: "missing-file", message: `${where} is missing: ${t.description}.` }];
    } else {
      const settings = state.settings ? { periodStart: state.settings.periodStart, yearEnd: state.settings.yearEnd } : undefined;
      problems = await checkFile(slot, slot === "journals" ? list : list[0], { columnMap: state.columnMaps[slot], settings });
    }
    out.push({ slot, label: t.label, path: where, required, files: list.map((f) => f.name), problems });
  }
  return out;
}

/** Last year's year-end, a year before this one. */
export function priorYearEnd(yearEnd: string) {
  const [y, m, d] = yearEnd.split("-");
  return `${Number(y) - 1}-${m}-${d}`;
}

/** Opening balances and comparatives from last year's audited files, or the problems in the way. */
export async function priorFromFolder(state: FolderState): Promise<{ prior: PriorYear | null; problems: FolderProblem[] }> {
  const problems: FolderProblem[] = [];
  for (const slot of PRIOR_SLOTS) {
    if (!state.files[slot]) problems.push({ slot, file: SLOT_PATHS[slot], code: "missing-file", message: `${SLOT_PATHS[slot]} is missing: ${SLOT_TEMPLATES[slot].description.replace(/;.*$/, "")}. ${slot === "priorYearTb" ? "Opening balances come" : "Comparatives come"} from it.` });
  }
  if (problems.length || !state.settings) return { prior: null, problems };
  const built = await buildPriorFromFiles({
    priorYearTb: state.files.priorYearTb![0],
    priorYearStatements: state.files.priorYearStatements![0],
    yearEnd: priorYearEnd(state.settings.yearEnd),
    accountMap: state.accountMap,
    columnMap: state.columnMaps.priorYearTb,
    presentationUnit: state.settings.presentationUnit,
  });
  return built.prior ? { prior: built.prior, problems: [] } : { prior: null, problems: built.problems };
}

/** The engine input for a folder, or every problem that keeps the run from starting. */
export async function engagementInput(state: FolderState): Promise<{ input: EngagementInput | null; problems: FolderProblem[] }> {
  const problems: FolderProblem[] = [
    ...state.settingsProblems.map((message) => ({ file: SIDE_FILES.engagement, code: "settings" as const, message: message.startsWith(SIDE_FILES.engagement) ? message : `${SIDE_FILES.engagement}: ${message}` })),
    ...state.sideFileProblems,
  ];
  const { prior, problems: priorProblems } = await priorFromFolder(state);
  problems.push(...priorProblems);
  if (problems.length || !state.settings) return { input: null, problems };
  return {
    input: { files: engineFiles(state), settings: state.settings, prior, columnMaps: state.columnMaps, accountMap: state.accountMap, classifications: state.classifications },
    problems: [],
  };
}
