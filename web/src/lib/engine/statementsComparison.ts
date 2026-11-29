// Compares the four client-prepared statements with the rebuilt figures:
//   (a) face: each line figure equals the rebuilt figure, rounded to the presentation unit, exactly;
//   (b) casting: each total adds up from the presented figures (a total that adds up from the
//       rebuilt figures of its components is left to the component's own (a) difference);
//   (c) cross-statement: profit, closing cash and total equity agree across statements;
//   (d) comparatives: each comparative equals last year's audited figure.
import { CROSS_STATEMENT, LAYOUT, PL, STATEMENT_NAMES, type Caption, type RebuildContext } from "./catalogue";
import { roundToUnit, sum } from "./money";
import type { PresentedStatements } from "./statementsReader";
import type { SourceRef, StatementDifference, StatementFigures, StatementName, StatementRow, StatementsComparison } from "./types";

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Rebuilt figures of every caption, rounded to the presentation unit (totals cast from their rounded parts). */
export function rebuildStatements(ctx: RebuildContext, unit: number): StatementFigures {
  return figuresBy((c) => ("rebuild" in c ? roundToUnit(c.rebuild(ctx), unit) : 0));
}

/** Last year's audited figures as this year's comparatives should show them, in the presentation unit. */
function expectedComparatives(audited: StatementFigures, unit: number): StatementFigures {
  return figuresBy((c, statement) => roundToUnit(audited[statement]?.[c.caption] ?? 0, unit));
}

function figuresBy(lineValue: (c: Caption, statement: StatementName) => number): StatementFigures {
  const out = Object.fromEntries(STATEMENT_NAMES.map((s) => [s, {}])) as StatementFigures;
  for (const statement of [PL, ...STATEMENT_NAMES.filter((s) => s !== PL)]) {
    for (const c of LAYOUT[statement]) {
      out[statement][c.caption] =
        c.kind === "total" ? sum(c.of.map((p) => out[statement][p] ?? 0)) : c.kind === "carried" ? out[c.from[0]][c.from[1]] : lineValue(c, statement);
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
  const scaled = (v: number | null) => (v == null ? null : v * unit);
  const find = (statement: StatementName, caption: string) => presented[statement].find((r) => norm(r.caption) === norm(caption));
  const current = (statement: StatementName, caption: string) => scaled(find(statement, caption)?.current ?? null);
  const source = (statement: StatementName, caption: string): SourceRef[] => [{ slot: "clientStatements", file: input.file, caption: `${statement}: ${caption}` }];
  const add = (d: Omit<StatementDifference, "key" | "difference" | "sources">) => {
    const difference = sum([d.actual, -d.expected]);
    if (difference === 0) return;
    differences.push({ ...d, key: `${d.kind}|${d.statement}|${d.lineItem}`, difference, sources: source(d.statement, d.lineItem) });
  };

  for (const statement of STATEMENT_NAMES) {
    const known = new Set(LAYOUT[statement].map((c) => norm(c.caption)));
    for (const r of presented[statement]) if (!known.has(norm(r.caption))) unrecognisedCaptions.push({ statement, caption: r.caption });

    for (const c of LAYOUT[statement]) {
      const row = find(statement, c.caption);
      const presentedValue = scaled(row?.current ?? null);
      const comparative = scaled(row?.comparative ?? null);
      const expected = rebuilt[statement][c.caption];
      rows.push({
        statement,
        caption: c.caption,
        kind: c.kind === "total" ? "total" : "line",
        presented: presentedValue,
        rebuilt: expected,
        comparative,
        auditedPriorYear: comparatives[statement][c.caption],
      });

      if (c.kind === "total") {
        // (b) casting
        const parts = c.of.map((p) => current(statement, p) ?? 0);
        const presentedSum = sum(parts);
        const rebuiltSum = sum(c.of.map((p) => rebuilt[statement][p]));
        const actual = presentedValue ?? 0;
        if (actual !== presentedSum && actual !== rebuiltSum) {
          add({
            check: "casting",
            kind: "statement-casting",
            statement,
            lineItem: c.caption,
            description:
              presentedValue == null
                ? `${c.caption} is not presented on the ${statement.toLowerCase()} although its components are.`
                : `${c.caption} on the ${statement.toLowerCase()} does not add up from the figures presented above it (${c.of.join(", ")}).`,
            expected: presentedSum,
            actual,
          });
        }
      } else {
        // (a) face
        add({
          check: "face",
          kind: "statement-amount",
          statement,
          lineItem: c.caption,
          description:
            presentedValue == null
              ? `${c.caption} is not presented on the ${statement.toLowerCase()} although the rebuilt figure is not nil.`
              : `${c.caption} on the ${statement.toLowerCase()} does not agree with the rebuilt figure from the mapped trial balance, rounded to the presentation unit.`,
          expected,
          actual: presentedValue ?? 0,
        });
      }

      // (d) comparatives
      add({
        check: "comparative",
        kind: "statement-comparative",
        statement,
        lineItem: c.caption,
        description: `The comparative for ${c.caption} on the ${statement.toLowerCase()} does not agree with last year's audited figure.`,
        expected: comparatives[statement][c.caption],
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

  return { presentationUnit: unit, rows, differences, unrecognisedCaptions, rebuilt };
}
