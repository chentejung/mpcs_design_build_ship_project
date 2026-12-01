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
  /**
   * The reporting entity is a group (a parent with subsidiaries, reporting from a consolidated trial
   * balance): statement titles read "Consolidated statement of …". Absent means a single entity.
   */
  group?: boolean;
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
  /**
   * Optional: last year's net postings by statement line and calendar month (12 numbers, January
   * first, debit positive), for the change analysis's monthly comparison. A completed engagement
   * publishes it from its journals; uploaded prior-year files have none.
   */
  monthly?: Record<string, number[]>;
};

/** Per slot: the client's column header → the schedule template field it holds. */
export type ColumnMaps = Partial<Record<SlotId, Record<string, string>>>;

export type TradeReceivablesComponent = "gross" | "loss-allowance";

export type AccountMapping = {
  /** A statement line, e.g. "Trade receivables" (see STATEMENT_LINES); with the component, an account-mapping target (see accountTargets). */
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
  /**
   * The cycles the auditor chose to examine (names from CYCLES). Absent means every cycle. A cycle's
   * own files (SlotTemplate.cycle) are required only when it is chosen; the revenue cycle's in-depth
   * checks and journal-line classification run only when it is chosen. Every account is still
   * mapped and every line still appears on the statements and in the change analysis; unchosen
   * cycles get the trial-balance (shallow) check only.
   */
  cycles?: string[];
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

/** A journal line behind a reconciling difference (debit positive). */
export type ReconcilingLine = { entry: string; date: string; account: string; accountName: string; description: string; amount: number; source: SourceRef };

/**
 * The transactions that make a difference between a client schedule and the trial balance, found by
 * comparing the schedule's lines with the journal export's lines on the same accounts.
 */
export type Reconciliation = {
  /** In the journal export but not on the schedule. */
  journalOnly: ReconcilingLine[];
  /** On the schedule but not in the journal export. */
  scheduleOnly: ReconcilingLine[];
  /** The same entry and account in both, with a different amount (debit positive). */
  amountDiffers: { entry: string; date: string; account: string; accountName: string; description: string; journal: number; schedule: number; sources: SourceRef[] }[];
  /** How much of the difference these lines explain, and what is left (in the difference's terms). */
  explained: number;
  unexplained: number;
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
  /** For a schedule that disagrees with the trial balance: the journal lines that make the difference. */
  reconciliation?: Reconciliation;
};

export type Rank = "above-pm" | "between" | "clearly-trivial";

/** An item needing the auditor's judgement, ranked by performance materiality and clearly trivial. */
export type JudgementFlag = Omit<Difference, "candidates" | "reconciliation"> & { rank: Rank };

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

/** One reason a figure moved, worked out by code from the TB, journals and last year's figures. */
export type ChangeDriver = {
  kind: "account" | "movement" | "entries" | "month" | "ratio";
  /** E.g. "1100 Trade receivables – control", "Credit sales", "JE0412 Price increase", "December". */
  label: string;
  priorYear: number | null;
  currentYear: number | null;
  change: number | null;
  /** A sentence written by code (no AI) that says what the driver shows. */
  detail: string;
  sources: SourceRef[];
};

/**
 * The initial analytical review of one statement line or caption: how it moved against last year's
 * audited figure, what drove the change, and where the auditor should look deeper. Never a
 * difference: it informs the auditor's work, it does not stop the run.
 */
export type ChangeAnalysis = {
  key: string;
  statement: StatementName;
  /** The statement line (as in Fluctuation.lineItem). */
  lineItem: string;
  cycle: string;
  priorYear: number;
  currentYear: number;
  change: number;
  changePercent: number | null;
  /** Exceeds both fluctuation thresholds. */
  needsExplanation: boolean;
  /** One sentence written by code, e.g. "Up 18,000 (12.0%): credit sales rose by 25,000 while credit notes rose by 7,000." */
  summary: string;
  /** Largest first. */
  drivers: ChangeDriver[];
  /** Questions and procedures the analysis points to, written by code. */
  lookDeeper: string[];
};

/** A ratio compared with last year, e.g. receivable days or gross margin. */
export type KeyRatio = {
  key: string;
  name: string;
  /** How it is worked out, in words, e.g. "Trade receivables (gross) ÷ revenue × 365". */
  formula: string;
  unit: "percent" | "days" | "times";
  priorYear: number | null;
  currentYear: number | null;
  /** A sentence written by code on what the movement may mean. */
  comment: string;
  /** The cycle the ratio informs. */
  cycle: string;
};

/** One row of a primary statement as presented with this year's and last year's figures. */
export type PresentedRow = {
  key: string;
  label: string;
  section: string | null;
  /** Statement of changes in equity: the equity column, or null for the total column. */
  column: string | null;
  kind: "line" | "total";
  /** The disclosure note the caption refers to (DisclosureNote.key), if any. */
  note: string | null;
  /** In currency units, rounded to the presentation unit. */
  currentYear: number | null;
  priorYear: number | null;
};

export type PresentedStatement = {
  statement: StatementName;
  /** The full title, e.g. "Statement of profit or loss for the year ended 31 December 2026" or "Consolidated statement of financial position as at 31 December 2026". */
  title: string;
  /** Column headings, e.g. { currentYear: "2026", priorYear: "2025" }. */
  columns: { currentYear: string; priorYear: string };
  rows: PresentedRow[];
};

/** A disclosure note breaking a face caption into the note lines accounts map to, with the accounts. */
export type DisclosureNote = {
  /** Unique, e.g. "Trade and other receivables". */
  key: string;
  title: string;
  statement: StatementName;
  lines: {
    /** The note line (an account-mapping target), e.g. "Loss allowance". */
    label: string;
    currentYear: number;
    priorYear: number;
    accounts: { account: string; name: string; currentYear: number; priorYear: number }[];
  }[];
  total: { currentYear: number; priorYear: number };
};

/**
 * The four primary statements built from the examined figures. "audited" once the stop rule passed
 * (the rebuilt figures, which the client's statements were compared against); "draft" when the run
 * stopped, so the figures still rest on unresolved differences.
 */
export type FinancialStatements = {
  status: "audited" | "draft";
  /** A sentence on what the figures are, e.g. "Rebuilt from the trial balance after the stop rule passed; before proposed adjustments." */
  basis: string;
  statements: PresentedStatement[];
  notes: DisclosureNote[];
};

export type RollforwardRow = { label: string; rebuilt: number; schedule: number | null };

export type Rollforward = {
  title: string;
  /** "schedule": every row is from the client's schedule (no rebuilt column); absent: rebuilt from the journals and compared with the schedule. */
  basis?: "schedule";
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
  /** The initial analytical review, one per statement line with a figure this year or last. Optional: runs recorded before it have none. */
  changeAnalysis?: ChangeAnalysis[];
  ratios?: KeyRatio[];
  /** Optional: runs recorded before it have none. */
  financialStatements?: FinancialStatements;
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
