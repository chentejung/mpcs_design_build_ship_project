// Compares the four client-prepared statements with the rebuilt figures:
//   (a) face: each line figure equals the rebuilt figure, rounded to the presentation unit, exactly;
//   (b) casting: each total adds up from the presented figures (a total that adds up from the
//       rebuilt figures of its components is left to the component's own (a) difference);
//   (c) cross-statement: profit, closing cash and total equity agree across statements;
//   (d) comparatives: each comparative equals last year's audited figure.
// Presented rows are matched to the template's captions by caption, then by section where a caption
// appears more than once (Loans and borrowings under non-current and current liabilities), then by
// order; the statement of changes in equity also by column. A caption the template now presents as
// one (Trade and other receivables) is still read from older statements that present its former
// captions separately, as their sum.
import { auditedFigure, CROSS_STATEMENT, LAYOUT, PL, SOCE, STATEMENT_NAMES, STATEMENTS_TEMPLATE, type Caption, type RebuildContext } from "./catalogue";
import { round2, roundToUnit, sum } from "./money";
import { normCaption, type PresentedRow, type PresentedStatements } from "./statementsReader";
import type { SourceRef, StatementDifference, StatementFigures, StatementName, StatementRow, StatementsComparison } from "./types";

/**
 * Rebuilt figures of every caption, rounded to the presentation unit (totals cast from their rounded
 * parts); with a null unit, unrounded (to the cent).
 */
export function rebuildStatements(ctx: RebuildContext, unit: number | null): StatementFigures {
  return figuresBy((c) => ("rebuild" in c ? (unit == null ? round2(c.rebuild(ctx)) : roundToUnit(c.rebuild(ctx), unit)) : 0));
}

/**
 * Last year's audited figures as this year's comparatives should show them, in the presentation unit
 * (figures recorded under a caption's earlier keys included; totals cast from the rounded lines).
 */
export function expectedComparatives(audited: StatementFigures, unit: number): StatementFigures {
  return figuresBy((c, statement) => roundToUnit(auditedFigure(audited, statement, c), unit));
}

function figuresBy(lineValue: (c: Caption, statement: StatementName) => number): StatementFigures {
  const out = Object.fromEntries(STATEMENT_NAMES.map((s) => [s, {}])) as StatementFigures;
  for (const statement of [PL, ...STATEMENT_NAMES.filter((s) => s !== PL)]) {
    for (const c of LAYOUT[statement]) {
      out[statement][c.key] = c.kind === "total" ? sum(c.of.map((p) => out[statement][p] ?? 0)) : c.kind === "carried" ? out[c.from[0]][c.from[1]] : lineValue(c, statement);
    }
  }
  return out;
}

const names = (c: Caption) => [c.caption, ...(c.aliases ?? [])].map(normCaption);

/** Whether a caption applies to the presented statement: the SOCE's column figures only when it is columnar. */
const applies = (presented: PresentedStatements, statement: StatementName, c: Caption) => !(statement === SOCE && c.column && !presented[SOCE].some((r) => r.column));

/** The presented row of each caption, by key, and the presented rows no caption matched. */
export function matchPresented(presented: PresentedStatements, statement: StatementName) {
  const rows = presented[statement] ?? [];
  const layout = LAYOUT[statement];
  const matched = new Map<string, PresentedRow>();
  const used = new Set<PresentedRow>();
  for (const c of layout) {
    if (!applies(presented, statement, c)) continue;
    const same = (r: PresentedRow) => names(c).includes(normCaption(r.caption)) && (r.column ?? null) === (c.column ?? null);
    const candidates = rows.filter((r) => same(r) && !used.has(r));
    const twins = layout.filter((x) => names(x).some((n) => names(c).includes(n)) && (x.column ?? null) === (c.column ?? null));
    let row: PresentedRow | undefined = candidates[0];
    if (twins.length > 1 && candidates.some((r) => r.section)) {
      // A caption the template uses twice: the section heading above it says which one it is.
      row = candidates.find((r) => r.section && c.section && normCaption(r.section) === normCaption(c.section));
    } else if (twins.length > 1) {
      // No section headings to tell them apart: the nth presented occurrence is the nth in the template.
      const remaining = twins.slice(twins.indexOf(c)).length;
      row = candidates[candidates.length - remaining];
    }
    if (!row && c.formerly) {
      // An older layout presenting the caption's former captions separately: read as their sum.
      const former = new Set(c.formerly.map(normCaption));
      const parts = rows.filter((r) => !used.has(r) && former.has(normCaption(r.caption)) && (r.column ?? null) === (c.column ?? null));
      if (parts.length) {
        const add = (which: "current" | "comparative") => (parts.every((r) => r[which] == null) ? null : sum(parts.map((r) => r[which] ?? 0)));
        parts.forEach((r) => used.add(r));
        row = { caption: c.caption, section: parts[0].section, column: c.column ?? null, current: add("current"), comparative: add("comparative") };
      }
    }
    if (row) {
      matched.set(c.key, row);
      used.add(row);
    }
  }
  return { matched, unmatched: rows.filter((r) => !used.has(r)) };
}

/** The presented figures by caption key, in currency units (absent captions are nil). */
export function presentedFigures(presented: PresentedStatements, which: "current" | "comparative", unit: number): StatementFigures {
  const out = Object.fromEntries(STATEMENT_NAMES.map((s) => [s, {}])) as StatementFigures;
  for (const statement of STATEMENT_NAMES) {
    const { matched } = matchPresented(presented, statement);
    for (const c of LAYOUT[statement]) {
      const row = matched.get(c.key);
      if (c.legacy && !row) continue;
      out[statement][c.key] = (row?.[which] ?? 0) * unit;
    }
  }
  return out;
}

export function compareStatements(input: {
  presented: PresentedStatements;
  ctx: RebuildContext;
  audited: StatementFigures;
  unit: 1 | 1000;
  file: string;
}): Omit<StatementsComparison, "examined" | "reason"> & { rebuilt: StatementFigures } {
  const { presented, unit } = input;
  const rebuilt = rebuildStatements(input.ctx, unit);
  const comparatives = expectedComparatives(input.audited, unit);
  const differences: StatementDifference[] = [];
  const rows: StatementRow[] = [];
  const unrecognisedCaptions: StatementsComparison["unrecognisedCaptions"] = [];
  const scaled = (v: number | null | undefined) => (v == null ? null : v * unit);
  const matches = Object.fromEntries(STATEMENT_NAMES.map((s) => [s, matchPresented(presented, s)])) as Record<StatementName, ReturnType<typeof matchPresented>>;
  const current = (statement: StatementName, key: string) => scaled(matches[statement].matched.get(key)?.current);
  const source = (statement: StatementName, key: string): SourceRef[] => [{ slot: "clientStatements", file: input.file, caption: `${statement}: ${key}` }];
  const add = (d: Omit<StatementDifference, "key" | "difference" | "sources">) => {
    const difference = sum([d.actual, -d.expected]);
    if (difference === 0) return;
    differences.push({ ...d, key: `${d.kind}|${d.statement}|${d.lineItem}`, difference, sources: source(d.statement, d.lineItem) });
  };

  for (const statement of STATEMENT_NAMES) {
    for (const r of matches[statement].unmatched) unrecognisedCaptions.push({ statement, caption: r.column ? `${r.caption} (${r.column})` : r.caption });

    for (const c of LAYOUT[statement]) {
      const row = matches[statement].matched.get(c.key);
      // A caption of older layouts only (other comprehensive income) is examined only when presented.
      if (c.legacy && !row) continue;
      const presentedValue = scaled(row?.current);
      const comparative = scaled(row?.comparative);
      const expected = rebuilt[statement][c.key];
      rows.push({
        statement,
        caption: c.key,
        label: c.caption,
        section: c.section ?? null,
        column: c.column ?? null,
        kind: c.kind === "total" ? "total" : "line",
        presented: presentedValue,
        rebuilt: expected,
        comparative,
        auditedPriorYear: comparatives[statement][c.key],
      });
      if (!applies(presented, statement, c)) continue;
      const where = `the ${statement.toLowerCase()}${c.column ? ` (${c.column} column)` : ""}`;

      if (c.kind === "total") {
        // (b) casting, down the column and, for the SOCE total column, across it as well
        for (const parts of [c.of, ...(c.alsoOf ? [c.alsoOf] : [])]) {
          const presentedSum = sum(parts.map((p) => current(statement, p) ?? 0));
          const rebuiltSum = sum(parts.map((p) => rebuilt[statement][p]));
          const actual = presentedValue ?? 0;
          if (actual === presentedSum || actual === rebuiltSum) continue;
          add({
            check: "casting",
            kind: "statement-casting",
            statement,
            lineItem: c.key,
            description:
              presentedValue == null
                ? `${c.caption} is not presented on ${where} although its components are.`
                : `${c.caption} on ${where} does not add up from the figures presented for ${parts.join(", ")}.`,
            expected: presentedSum,
            actual,
          });
          break;
        }
      } else {
        // (a) face
        add({
          check: "face",
          kind: "statement-amount",
          statement,
          lineItem: c.key,
          description:
            presentedValue == null
              ? `${c.caption} is not presented on ${where} although the rebuilt figure is not nil.`
              : `${c.caption} on ${where} does not agree with the rebuilt figure from the mapped trial balance and journals, rounded to the presentation unit.`,
          expected,
          actual: presentedValue ?? 0,
        });
      }

      // (d) comparatives
      add({
        check: "comparative",
        kind: "statement-comparative",
        statement,
        lineItem: c.key,
        description: `The comparative for ${c.caption} on ${where} does not agree with last year's audited figure.`,
        expected: comparatives[statement][c.key],
        actual: comparative ?? 0,
      });
    }
  }

  // (c) cross-statement
  for (const x of CROSS_STATEMENT) {
    const a = current(...x.a) ?? 0;
    const b = current(...x.b) ?? 0;
    add({
      check: "cross-statement",
      kind: "statement-cross-statement",
      statement: x.b[0],
      lineItem: x.b[1],
      description: `${x.name} on the ${x.b[0].toLowerCase()} (${x.b[1]}) does not agree with the ${x.a[0].toLowerCase()} (${x.a[1]}).`,
      expected: a,
      actual: b,
    });
  }

  return { presentationUnit: unit, rows, differences, unrecognisedCaptions, template: { name: STATEMENTS_TEMPLATE.name, version: STATEMENTS_TEMPLATE.version }, rebuilt };
}
