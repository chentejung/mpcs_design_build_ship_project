// The note composition the auditor confirms on the account mapping. Pure (no engine or database
// imports), so the mapping table can work it out in the browser as the auditor changes a row.

/** A face caption (and its disclosure note) with the note lines accounts map to, in presentation order. */
export type TargetGroup = { note: string; statement: string; cycle: string; targets: string[] };

export type NoteComposition = {
  notes: { note: string; statement: string; lines: { target: string; accounts: { account: string; name: string }[] }[] }[];
  unmapped: { account: string; name: string }[];
};

/**
 * Every note line with the accounts mapped to it, in presentation order; note lines no account maps
 * to are left out, and accounts still unmapped are listed apart.
 */
export function noteComposition(rows: { account: string; name: string; target: string | null }[], groups: TargetGroup[]): NoteComposition {
  const notes = groups
    .map((g) => ({
      note: g.note,
      statement: g.statement,
      lines: g.targets.map((target) => ({ target, accounts: rows.filter((r) => r.target === target).map((r) => ({ account: r.account, name: r.name })) })).filter((l) => l.accounts.length),
    }))
    .filter((g) => g.lines.length);
  const known = new Set(groups.flatMap((g) => g.targets));
  const unmapped = rows.filter((r) => !r.target || !known.has(r.target)).map((r) => ({ account: r.account, name: r.name }));
  return { notes, unmapped };
}
