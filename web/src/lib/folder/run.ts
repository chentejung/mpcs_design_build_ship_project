// Runs the engine over an engagement folder and records the run permanently in runs/<run-id>/.
import fs from "node:fs";
import path from "node:path";
import {
  examineEngagement,
  type AccountMap,
  type Classifications,
  type ColumnMaps,
  type EngagementSettings,
  type RunResult,
} from "@/lib/engine";
import { buildWorkpapers } from "@/lib/export/workpapers";
import { RUNS_DIR } from "./layout";
import { renderFlagsMd } from "./flagsMd";
import { engagementInput, readFolder, slotStatus, type FolderFile, type FolderProblem, type FolderState } from "./read";

/** A run refused before any check: preparation in the folder is incomplete. */
export type FolderRefusal = { outcome: "refused"; problems: FolderProblem[] };

/** runs/<run-id>/run.json: the result (or refusal) and everything the run used. Never edited. */
export type RunRecord = {
  runId: string;
  recordedAt: string;
  startedBy: string;
  client: string;
  framework: string | null;
  settings: EngagementSettings | null;
  files: FolderFile[];
  inputsHash: string;
  preparation: { columnMaps: ColumnMaps; accountMap: AccountMap; classifications: Classifications; priorSource: "prior-year-files" };
  /** Flag, difference or fluctuation key (or "review|<topic>") → the agents' narrative. */
  narratives: Record<string, string>;
  result: RunResult | FolderRefusal;
};

/** Every key a narrative may be attached to in a result. */
export function resultKeys(result: RunResult | FolderRefusal): Set<string> {
  if (result.outcome === "refused") return new Set();
  return new Set([
    ...result.differences.map((d) => d.key),
    ...result.judgementFlags.map((f) => f.key),
    ...result.statements.differences.map((d) => d.key),
    ...result.fluctuations.map((f) => f.key),
  ]);
}

/** Runs the engine on the folder's current files and side files; writes nothing. */
export async function examineFolder(dir: string): Promise<{ state: FolderState; result: RunResult | FolderRefusal }> {
  const state = readFolder(dir);
  const { input, problems } = await engagementInput(state);
  if (!input) {
    // Name every file problem too, so one round of fixes can clear them all.
    const fileProblems = (await slotStatus(state)).flatMap((s) => s.problems).filter((p) => !problems.some((q) => q.slot === p.slot && q.code === p.code));
    return { state, result: { outcome: "refused", problems: [...problems, ...fileProblems] } };
  }
  const result = await examineEngagement(input);
  return { state, result };
}

export function runIds(dir: string): string[] {
  const runs = path.join(path.resolve(dir), RUNS_DIR);
  if (!fs.existsSync(runs)) return [];
  return fs
    .readdirSync(runs)
    .filter((d) => fs.existsSync(path.join(runs, d, "run.json")))
    .sort();
}

/** A recorded run: the latest when no id is given. */
export async function readRun(dir: string, runId?: string): Promise<RunRecord> {
  const id = runId ?? runIds(dir).at(-1);
  if (!id) throw new Error(`${dir} has no recorded run yet.`);
  const file = path.join(path.resolve(dir), RUNS_DIR, id, "run.json");
  if (!fs.existsSync(file)) throw new Error(`Run ${id} has no run.json.`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as RunRecord;
}

function newRunId(runsDir: string, now: Date) {
  const base = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  let id = base;
  for (let n = 2; fs.existsSync(path.join(runsDir, id)); n++) id = `${base}-${n}`;
  return id;
}

export type RecordRunOptions = {
  /** Flag key → narrative, written by the agents from a preview of the same inputs. */
  narratives?: Record<string, string>;
  startedBy?: string;
  now?: Date;
};

/**
 * Runs the engine and records the run: runs/<run-id>/run.json, flags.md and, unless refused,
 * workpapers.xlsx. A narrative whose key is neither in the result nor "review|<topic>" fails the
 * run before anything is written, so a typo never leaves an unexplained flag.
 */
export async function recordRun(dir: string, options: RecordRunOptions = {}): Promise<{ runId: string; runDir: string; record: RunRecord }> {
  const { state, result } = await examineFolder(dir);
  const narratives = options.narratives ?? {};
  const keys = resultKeys(result);
  const unknown = Object.keys(narratives).filter((k) => !keys.has(k) && !k.startsWith("review|"));
  if (unknown.length) throw new Error(`Narratives for keys this run does not have (rebuild the preview and try again): ${unknown.join(", ")}`);

  const runsDir = path.join(state.dir, RUNS_DIR);
  fs.mkdirSync(runsDir, { recursive: true });
  const now = options.now ?? new Date();
  const runId = newRunId(runsDir, now);
  const runDir = path.join(runsDir, runId);
  const record: RunRecord = {
    runId,
    recordedAt: now.toISOString(),
    startedBy: options.startedBy ?? "audit-cli",
    client: state.meta.client,
    framework: state.meta.framework,
    settings: state.settings,
    files: state.used,
    inputsHash: state.inputsHash,
    preparation: { columnMaps: state.columnMaps, accountMap: state.accountMap, classifications: state.classifications, priorSource: "prior-year-files" },
    narratives,
    result,
  };
  fs.mkdirSync(runDir);
  fs.writeFileSync(path.join(runDir, "run.json"), JSON.stringify(record, null, 2) + "\n");
  fs.writeFileSync(path.join(runDir, "flags.md"), renderFlagsMd(record));
  if (result.outcome !== "refused") {
    const meta = { client: state.meta.client, reportingYear: Number(result.settings.yearEnd.slice(0, 4)), runNumber: runIds(state.dir).length, startedAt: record.recordedAt, startedBy: record.startedBy };
    fs.writeFileSync(path.join(runDir, "workpapers.xlsx"), buildWorkpapers(result, meta));
  }
  return { runId, runDir, record };
}
