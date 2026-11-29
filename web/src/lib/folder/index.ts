// The engagement-folder adapter: reads a folder into the engine's input, records permanent runs, and
// renders what the Claude Code skills show the auditor. Used by scripts/audit-cli.ts.
export { readFolder, engagementInput, type FolderProblem, type FolderState } from "./read";
export { scanFolder, type ScanResult } from "./scan";
export { examineFolder, recordRun, readRun, runIds, resultKeys, type RunRecord, type FolderRefusal } from "./run";
export { renderFlagsMd } from "./flagsMd";
export { writeFixtureFolders, FIXTURE_FOLDERS } from "./fixtures";
export { checkAgainstAnswerKey, renderCheckReport, type CheckReport } from "./check";
export { parseEngagementMd, SETTING_DEFAULTS } from "./settings";
export { SLOT_PATHS, SIDE_FILES, DRAFTS_DIR, RUNS_DIR, STATUS_PAGE } from "./layout";
export { addAdjustments, applyAdjustments, readAdjustments, readDispositions, type ProposedAdjustment, type Disposition } from "./adjust";
export { buildStatusPage, writeStatusPage } from "./status";
