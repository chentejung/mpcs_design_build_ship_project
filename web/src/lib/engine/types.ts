// Public types of the examination engine. Everything in RunResult is plain JSON (it is stored in
// Postgres jsonb), so no Dates, Maps or functions.

/** One uploaded file: its name (shown in sources) and its bytes. */
export type UploadedFile = { name: string; data: ArrayBuffer | Uint8Array };

/** Upload slots of an engagement. The journal export slot may hold one file per month. */
export type SlotId =
  | "currentTb"
  | "journals"
  | "agedListing"
  | "clientStatements"
  | "arSchedule"
  | "revenueSchedule"
  | "provisionMatrix"
  | "priorYearTb"
  | "priorYearStatements"
  /** Additional resources: optional reference files the examination never reads. */
  | "additional";

export type EngagementFiles = {
  currentTb?: UploadedFile;
  journals?: UploadedFile[];
  agedListing?: UploadedFile;
  clientStatements?: UploadedFile;
  /** Optional: checked when present, otherwise the rollforwards come from the journals alone. */
  arSchedule?: UploadedFile;
  /** Optional. */
  revenueSchedule?: UploadedFile;
  /** Optional. */
  provisionMatrix?: UploadedFile;
};

export type EngagementSettings = {
  /** ISO date, e.g. "2026-01-01". */
  periodStart: string;
  /** ISO date, e.g. "2026-12-31". */
  yearEnd: string;
  /** The unit the client-prepared statements are presented in: whole currency units or thousands. */
  presentationUnit: 1 | 1000;
  performanceMateriality: number;
  clearlyTrivial: number;
  /** Percentage, e.g. 10 for 10%. A fluctuation needs explanation when it exceeds both thresholds. */
  fluctuationPercent: number;
  fluctuationAmount: number;
};

export type StatementName =
  | "Statement of financial position"
  | "Statement of profit or loss"
  | "Statement of changes in equity"
  | "Statement of cash flows";

/** Figures by statement and caption key (StatementRow.caption), in currency units (not the presentation unit). */
export type StatementFigures = Record<StatementName, Record<string, number>>;

/**
 * Last year's audited position. A completed engagement publishes it as `RunResult.closingBalances`;
 * in a client's first year it is built from the uploaded prior-year TB and statements with
 * `buildPriorFromFiles`.
 */
export type PriorYear = {
  /** ISO date of last year's year-end. */
  yearEnd: string;
  /**
   * Closing balances after closing entries (profit or loss closed to retained earnings), by account,
   * debit positive: this year's opening balances.
   */
  balances: Record<string, number>;
  /** The audited trial balance before closing entries, by account, debit positive (lead schedules). */
  trialBalance: Record<string, number>;
  /** Last year's audited statement figures: this year's comparatives and fluctuation base. */
  statements: StatementFigures;
};

/** Per slot: the client's column header → the schedule template field it holds. */
export type ColumnMaps = Partial<Record<SlotId, Record<string, string>>>;

export type TradeReceivablesComponent = "gross" | "loss-allowance";

export type AccountMapping = {
  /** A statement line, e.g. "Trade receivables" (see STATEMENT_LINES). */
  lineItem: string;
  /** Required for accounts mapped to Trade receivables. */
  component?: TradeReceivablesComponent;
};

/** Every TB account → the statement line it rolls up into. */
export type AccountMap = Record<string, AccountMapping>;

export type GrossCategory = "credit-sale" | "receipt" | "credit-note" | "write-off" | "fx" | "reclassification";
export type AllowanceCategory = "charge" | "reversal" | "write-off-used" | "fx";
export type LineCategory = GrossCategory | AllowanceCategory;

export type LineClassification = {
  /** The confirmed category, or "deferred" to leave the line in "Unclassified". */
  category: LineCategory | "deferred";
  /** True when the auditor confirmed an AI suggestion (raises a judgement flag). */
  aiSuggested?: boolean;
};

/** Journal line id (as returned by listUnclassifiedLines) → the auditor's classification. */
export type Classifications = Record<string, LineClassification>;

export type EngagementInput = {
  files: EngagementFiles;
  settings: EngagementSettings;
  /** Null while opening balances are pending: the run is refused. */
  prior: PriorYear | null;
  columnMaps: ColumnMaps;
  accountMap: AccountMap;
  classifications: Classifications;
};

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type SourceRef = {
  slot: SlotId | "prior";
  file?: string;
  sheet?: string;
  row?: number;
  entry?: string;
  caption?: string;
};

export type Candidate = {
  test: string;
  matched: boolean;
  note: string;
  amount?: number;
  entries?: string[];
};

/** A stop-rule item: any non-zero difference, to the cent. */
export type Difference = {
  key: string;
  kind: string;
  lineItem: string | null;
  movement: string | null;
  description: string;
  expected: number;
  actual: number;
  /** actual − expected */
  difference: number;
  sources: SourceRef[];
  restsOnUnclassified: boolean;
  candidates: Candidate[];
};

export type Rank = "above-pm" | "between" | "clearly-trivial";

/** An item needing the auditor's judgement, ranked by performance materiality and clearly trivial. */
export type JudgementFlag = Omit<Difference, "candidates"> & { rank: Rank };

export type Fluctuation = {
  key: string;
  statement: StatementName;
  lineItem: string;
  priorYear: number;
  currentYear: number;
  change: number;
  /** Null when last year's figure was nil. */
  changePercent: number | null;
  needsExplanation: boolean;
};

export type RollforwardRow = { label: string; rebuilt: number; schedule: number | null };

export type Rollforward = {
  title: string;
  lineItem: string;
  rows: RollforwardRow[];
  openingAudited: number;
  closingRebuilt: number;
  closingSchedule: number | null;
  closingTb: number;
  closingListing: number | null;
};

export type LeadSchedule = {
  lineItem: string;
  accounts: {
    account: string;
    name: string;
    component: TradeReceivablesComponent | null;
    priorYear: number;
    currentYear: number;
    change: number;
  }[];
  totalPriorYear: number;
  totalCurrentYear: number;
};

export type ShallowCheck = {
  lineItem: string;
  accounts: string[];
  opening: number;
  movements: number;
  rebuiltClosing: number;
  tbClosing: number;
  difference: number;
};

export type CoverageDepth = "deep" | "shallow" | "not examined";

export type CoverageEntry = { lineItem: string; statement: StatementName; cycle: string; depth: CoverageDepth };

export type ClassifiedLine = {
  id: string;
  component: TradeReceivablesComponent;
  category: LineCategory | "unclassified";
  by: "rule" | "auditor" | "ai-confirmed" | "deferred";
  entry: string;
  date: string;
  account: string;
  description: string;
  amount: number;
};

export type StatementCheck = "face" | "casting" | "cross-statement" | "comparative";

export type StatementDifference = {
  key: string;
  check: StatementCheck;
  kind: "statement-amount" | "statement-casting" | "statement-cross-statement" | "statement-comparative";
  statement: StatementName;
  lineItem: string;
  description: string;
  expected: number;
  actual: number;
  difference: number;
  sources: SourceRef[];
};

export type StatementRow = {
  statement: StatementName;
  /** Unique within the statement (the template's key), e.g. "Loans and borrowings (current)". */
  caption: string;
  /** The caption as presented on the face, e.g. "Loans and borrowings". */
  label: string;
  /** The section the caption sits under (e.g. "Current liabilities"), or null. */
  section: string | null;
  /** Statement of changes in equity: the equity column ("Share capital", "Retained earnings"); null for the total column and other statements. */
  column: string | null;
  kind: "line" | "total";
  /** In currency units (presented figure × presentation unit). */
  presented: number | null;
  /** Rebuilt figure rounded to the presentation unit, in currency units. */
  rebuilt: number | null;
  comparative: number | null;
  auditedPriorYear: number | null;
};

export type StatementsComparison = {
  examined: boolean;
  /** Why the statements were not examined, when they were not. */
  reason: string | null;
  presentationUnit: 1 | 1000;
  rows: StatementRow[];
  differences: StatementDifference[];
  /** Captions on the client's statements that are not part of the template. */
  unrecognisedCaptions: { statement: StatementName; caption: string }[];
  /** The statements template the figures were compared against (name and version). */
  template?: { name: string; version: string };
};

export type ProvisionMatrixReperformance = {
  buckets: {
    bucket: string;
    listingGross: number;
    matrixGross: number | null;
    rate: number | null;
    reperformedAllowance: number;
    clientAllowance: number | null;
  }[];
  individuallyAssessed: { customer: string; gross: number; listingBalance: number; allowance: number }[];
  reperformedTotal: number;
  clientTotal: number;
  ledgerAllowance: number;
};

export type RunResult = {
  outcome: "stopped" | "statements-examined";
  settings: EngagementSettings;
  differences: Difference[];
  judgementFlags: JudgementFlag[];
  fluctuations: Fluctuation[];
  rollforwards: Rollforward[];
  leadSchedules: LeadSchedule[];
  shallowChecks: ShallowCheck[];
  coverage: CoverageEntry[];
  statements: StatementsComparison;
  classifications: ClassifiedLine[];
  provisionMatrix: ProvisionMatrixReperformance | null;
  /**
   * The position a completed engagement publishes as next year's `prior`: the TB closed to retained
   * earnings, and the statement figures (rebuilt, rounded to the presentation unit). Null when the
   * run stopped, because the statements were not examined.
   */
  closingBalances: PriorYear | null;
  notes: string[];
};

export type Problem = { slot?: SlotId; file?: string; code: ProblemCode; message: string };

export type ProblemCode =
  | "settings"
  | "opening-balances-pending"
  | "missing-file"
  | "unreadable-file"
  | "template"
  | "journal-months"
  | "unmapped-account"
  | "unknown-line-item"
  | "missing-component"
  | "unclassified-line";

/** A run refused before any check: preparation is incomplete. */
export type RunRefused = { outcome: "refused"; problems: Problem[] };
