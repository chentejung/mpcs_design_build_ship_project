// The examination engine: one pure function plus the preparation helpers the server calls.
// Fixtures live in ./fixtures (they need the `docx` dev dependency, so they are not re-exported).
export { examineEngagement } from "./examine";
export { buildPriorFromFiles } from "./prior";
export { adjustStatements } from "./adjustments";
export type { AdjustedRow, AdjustmentLine } from "./adjustments";
export { checkFile, listUnclassifiedLines, matchColumns, statementLines, suggestAccountMapping } from "./preparation";
export type { AccountSuggestion, ColumnMatch, UnclassifiedLine } from "./preparation";
export { SLOT_TEMPLATES, RUN_SLOTS } from "./templates";
export { CYCLES, STATEMENTS_TEMPLATE, STATEMENT_TITLES, accountTargets, mappingOfTarget, statementTitle, targetOfMapping } from "./catalogue";
export type { AccountTarget } from "./catalogue";
export type { SlotTemplate, SheetTemplate } from "./templates";
export * from "./types";
