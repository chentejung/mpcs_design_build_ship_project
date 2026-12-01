// The four primary statements as presented, with the disclosure notes that break each face caption
// into its note lines and their accounts (ADR 0004). Every figure is code-computed (ADR 0001): this
// year's from the rebuilt figures the client's statements are compared against, last year's from
// the audited figures and the audited trial balance.
import { balanceOf, type AccountSets } from "./accounts";
import { auditedFigure, captionLabel, LAYOUT, linesOf, PL, SOFP, STATEMENT_LINES, STATEMENT_NAMES, statementTitle, TRADE_RECEIVABLES, type StatementLine } from "./catalogue";
import { round2, roundToUnit, sum } from "./money";
import { expectedComparatives } from "./statementsComparison";
import type { DisclosureNote, EngagementSettings, FinancialStatements, PresentedRow, PresentedStatement, PriorYear, StatementFigures, StatementName } from "./types";

const sign = (l: StatementLine) => (l.presented === "debit" ? 1 : -1);

/**
 * Last year's figure of a note line as presented: the audited figure when the line is its face
 * caption's only one, otherwise its accounts on last year's audited trial balance.
 */
export function priorLineFigure(line: StatementLine, prior: PriorYear, sets: AccountSets): number {
  const caption = LAYOUT[line.statement].find((c) => c.key === line.caption);
  if (caption && linesOf(line.statement, line.caption).length === 1) return auditedFigure(prior.statements, line.statement, caption);
  return round2(sign(line) * balanceOf(prior.trialBalance, sets.of(line.name)));
}

/**
 * Rounds figures to the presentation unit so that they cast to a total (by default their rounded
 * sum): the figures furthest from their rounded value take the difference, one unit each.
 */
export function castToUnit(values: number[], unit: number, target = roundToUnit(sum(values), unit)): number[] {
  const rounded = values.map((v) => roundToUnit(v, unit));
  const diff = round2(target - sum(rounded));
  const steps = Math.round(Math.abs(diff) / unit);
  if (!steps || !values.length) return rounded;
  const dir = Math.sign(diff);
  const order = values.map((v, i) => ({ i, residual: (v - rounded[i]) * dir })).sort((a, b) => b.residual - a.residual || a.i - b.i);
  for (let k = 0; k < steps; k++) {
    const i = order[k % order.length].i;
    rounded[i] = round2(rounded[i] + dir * unit);
  }
  return rounded;
}

type Entry = {
  label: string;
  caption: string;
  accounts: { account: string; name: string; currentYear: number; priorYear: number }[];
};

/** The note lines of every face caption on the statement of financial position and of profit or loss, grouped by the note they are disclosed in. */
function noteEntries(sets: AccountSets, tb: Record<string, number>, prior: PriorYear, names: Map<string, string>) {
  const groups = new Map<string, { statement: StatementName; title: string; entries: Entry[] }>();
  for (const line of STATEMENT_LINES.filter((l) => l.statement === SOFP || l.statement === PL)) {
    const title = captionLabel(line);
    const groupKey = `${line.statement}|${title}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { statement: line.statement, title, entries: [] });
    const parts: [string, Set<string>][] = line.name === TRADE_RECEIVABLES ? [["Trade receivables", sets.gross], ["Loss allowance", sets.allowance]] : [[line.name, sets.of(line.name)]];
    for (const [label, accounts] of parts) {
      const listed = [...accounts].filter((a) => a in tb || a in prior.trialBalance).sort();
      groups.get(groupKey)!.entries.push({
        label,
        caption: line.caption,
        accounts: listed.map((account) => ({
          account,
          name: names.get(account) ?? "",
          currentYear: round2(sign(line) * (tb[account] ?? 0)),
          priorYear: round2(sign(line) * (prior.trialBalance[account] ?? 0)),
        })),
      });
    }
  }
  return groups;
}

/** One note per face caption the template discloses in more than one note line, each line with its accounts. */
function disclosureNotes(input: { rebuilt: StatementFigures; unit: number; sets: AccountSets; tb: Record<string, number>; prior: PriorYear; names: Map<string, string> }): DisclosureNote[] {
  const { rebuilt, unit } = input;
  const notes: DisclosureNote[] = [];
  for (const g of noteEntries(input.sets, input.tb, input.prior, input.names).values()) {
    if (g.entries.length < 2) continue;
    const lines: DisclosureNote["lines"] = [];
    for (const caption of [...new Set(g.entries.map((e) => e.caption))]) {
      const entries = g.entries.filter((e) => e.caption === caption);
      const cy = entries.map((e) => sum(e.accounts.map((a) => a.currentYear)));
      const py = entries.map((e) => sum(e.accounts.map((a) => a.priorYear)));
      // This year's lines cast to the face figure; last year's to their own rounded total.
      const cyRounded = castToUnit(cy, unit, rebuilt[g.statement][caption] ?? roundToUnit(sum(cy), unit));
      const pyRounded = castToUnit(py, unit);
      entries.forEach((e, i) => {
        if (!e.accounts.length && cyRounded[i] === 0 && pyRounded[i] === 0) return;
        const acy = castToUnit(e.accounts.map((a) => a.currentYear), unit, cyRounded[i]);
        const apy = castToUnit(e.accounts.map((a) => a.priorYear), unit, pyRounded[i]);
        lines.push({
          label: e.label,
          currentYear: cyRounded[i],
          priorYear: pyRounded[i],
          accounts: e.accounts.map((a, j) => ({ account: a.account, name: a.name, currentYear: acy[j], priorYear: apy[j] })),
        });
      });
    }
    if (!lines.length) continue;
    notes.push({
      key: g.title,
      title: g.title,
      statement: g.statement,
      lines,
      total: { currentYear: sum(lines.map((l) => l.currentYear)), priorYear: sum(lines.map((l) => l.priorYear)) },
    });
  }
  return notes;
}

/**
 * The four primary statements and their notes. `rebuilt` are the figures rounded to the presentation
 * unit (the ones the client's statements are compared against); last year's column is the audited
 * figures as this year's comparatives should show them.
 */
export function buildFinancialStatements(input: {
  settings: EngagementSettings;
  prior: PriorYear;
  rebuilt: StatementFigures;
  sets: AccountSets;
  tb: Record<string, number>;
  names: Map<string, string>;
  /** Stop-rule differences of the run: none means the figures are audited. */
  differences: number;
}): FinancialStatements {
  const { settings, prior, rebuilt } = input;
  const unit = settings.presentationUnit;
  const notes = disclosureNotes({ rebuilt, unit, sets: input.sets, tb: input.tb, prior, names: input.names });
  const noteOf = new Map(notes.map((n) => [`${n.statement}|${n.title}`, n.key]));
  const comparatives = expectedComparatives(prior.statements, unit);
  const columns = { currentYear: settings.yearEnd.slice(0, 4), priorYear: prior.yearEnd.slice(0, 4) };

  const statements: PresentedStatement[] = STATEMENT_NAMES.map((statement) => ({
    statement,
    title: statementTitle(statement, { yearEnd: settings.yearEnd, group: settings.group }),
    columns,
    rows: LAYOUT[statement]
      .filter((c) => !c.legacy)
      .map(
        (c): PresentedRow => ({
          key: c.key,
          label: c.caption,
          section: c.section ?? null,
          column: c.column ?? null,
          kind: c.kind === "total" ? "total" : "line",
          note: c.kind === "line" ? (noteOf.get(`${statement}|${c.caption}`) ?? null) : null,
          currentYear: rebuilt[statement][c.key] ?? null,
          priorYear: comparatives[statement][c.key] ?? null,
        }),
      )
      // Captions nil in both years are not presented.
      .filter((r) => (r.currentYear ?? 0) !== 0 || (r.priorYear ?? 0) !== 0),
  }));

  const audited = input.differences === 0;
  const unitWords = unit === 1000 ? "rounded to thousands" : "rounded to whole currency units";
  return {
    status: audited ? "audited" : "draft",
    basis: audited
      ? `Rebuilt from the trial balance and the year's journals after the stop rule passed, ${unitWords}; before proposed adjustments. Comparatives are last year's audited figures.`
      : `Draft: built from the client's trial balance and journals, but the run stopped on ${input.differences} difference(s), so the figures rest on unresolved differences. Comparatives are last year's audited figures.`,
    statements,
    notes,
  };
}
