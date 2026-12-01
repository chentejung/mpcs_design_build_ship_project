import { describe, expect, it } from "vitest";
import { SLOT_TEMPLATES, type SlotId } from "@/lib/engine";
import { CLASSIFYING_CYCLE, cycleFiles, examinedCycles, normaliseCycles } from "./cycles";
import { fixture } from "@/lib/engine/test-support";
import { accountRowsFor, fileSteps, isRequired, slotsInPlay, targetGroups, type OpeningState } from "./preparation";
import { noteComposition } from "./notes";
import type { FileVersion } from "./workspace";

const version = (slot: string): FileVersion => ({ id: `v-${slot}`, slot, version: 1, files: [], uploaded_by: "u1", uploaded_at: "2026-11-30T10:00:00Z" });

/** The slots in play with a file in each of `uploaded`. */
function slots(chosen: string[] | null, opening: OpeningState, uploaded: SlotId[]) {
  return slotsInPlay(chosen, opening).map((s) => ({ template: SLOT_TEMPLATES[s], required: isRequired(SLOT_TEMPLATES[s], opening), version: uploaded.includes(s) ? version(s) : null }));
}

const ENGAGEMENT: SlotId[] = ["currentTb", "journals", "clientStatements"];
const REVENUE: SlotId[] = ["agedListing", "arSchedule", "revenueSchedule", "provisionMatrix"];

describe("the slots in play", () => {
  it("asks only for the engagement files until cycles are chosen, then for the chosen cycles' own files", () => {
    expect(slotsInPlay(null, "completed-engagement")).toEqual(ENGAGEMENT);
    expect(slotsInPlay(["Tax cycle"], "completed-engagement")).toEqual(ENGAGEMENT);
    expect(slotsInPlay(["Revenue cycle", "Tax cycle"], "completed-engagement").sort()).toEqual([...ENGAGEMENT, ...REVENUE].sort());
  });

  it("adds last year's audited files while there is no completed prior engagement", () => {
    expect(slotsInPlay(null, "pending")).toEqual([...ENGAGEMENT, "priorYearTb", "priorYearStatements"]);
  });

  it("gives the revenue cycle its four files and every other cycle none", () => {
    expect(cycleFiles("Revenue cycle").map((t) => t.id).sort()).toEqual([...REVENUE].sort());
    expect(cycleFiles("Overheads cycle")).toEqual([]);
    expect(CLASSIFYING_CYCLE).toBe("Revenue cycle");
  });
});

describe("the file steps and the cycle choice", () => {
  it("locks the cycles until the engagement files are in", () => {
    expect(fileSteps({ slots: slots(null, "completed-engagement", ["currentTb"]), opening: "completed-engagement", chosen: null })).toEqual({
      engagement: "todo",
      cycles: "locked",
      cycleFiles: "locked",
      files: "todo",
    });
    expect(fileSteps({ slots: slots(null, "completed-engagement", ENGAGEMENT), opening: "completed-engagement", chosen: null })).toMatchObject({ engagement: "done", cycles: "todo", cycleFiles: "locked" });
  });

  it("keeps the engagement files to do while opening balances are pending", () => {
    expect(fileSteps({ slots: slots(null, "pending", ENGAGEMENT), opening: "pending", chosen: null }).engagement).toBe("todo");
  });

  it("asks for the revenue files once the revenue cycle is chosen", () => {
    const chosen = ["Revenue cycle"];
    expect(fileSteps({ slots: slots(chosen, "completed-engagement", [...ENGAGEMENT, "agedListing"]), opening: "completed-engagement", chosen })).toMatchObject({ cycles: "done", cycleFiles: "todo", files: "todo" });
    expect(fileSteps({ slots: slots(chosen, "completed-engagement", [...ENGAGEMENT, ...REVENUE]), opening: "completed-engagement", chosen })).toMatchObject({ cycleFiles: "done", files: "done" });
  });

  it("skips the cycle files when no chosen cycle needs any", () => {
    const chosen = ["Tax cycle", "Equity cycle"];
    expect(fileSteps({ slots: slots(chosen, "completed-engagement", ENGAGEMENT), opening: "completed-engagement", chosen })).toEqual({ engagement: "done", cycles: "done", cycleFiles: "skipped", files: "done" });
  });

  it("keeps a choice in presentation order and drops names that aren't cycles", () => {
    expect(normaliseCycles(["Tax cycle", "Revenue cycle", "Nope"])).toEqual(["Revenue cycle", "Tax cycle"]);
    expect([...examinedCycles(null)]).toHaveLength(7);
    expect([...examinedCycles(["Tax cycle"])]).toEqual(["Tax cycle"]);
  });
});

describe("the note composition on the account mapping", () => {
  it("groups the mapping targets under the face caption they are presented in", () => {
    const groups = targetGroups();
    const receivables = groups.find((g) => g.targets.includes("Trade receivables – gross"))!;
    expect(receivables.targets).toContain("Trade receivables – loss allowance");
    expect(receivables.note).toBe("Trade and other receivables");
    expect(receivables.targets).toEqual(expect.arrayContaining(["Other receivables", "Prepayments"]));
    expect(groups.flatMap((g) => g.targets)).toHaveLength(new Set(groups.flatMap((g) => g.targets)).size);
  });

  it("lists the accounts under each note line, leaving out empty lines and keeping the unmapped apart", () => {
    const groups = [
      { note: "Trade and other receivables", statement: "Statement of financial position", cycle: "Revenue cycle", targets: ["Trade receivables – gross", "Trade receivables – loss allowance", "Prepayments"] },
      { note: "Revenue", statement: "Statement of profit or loss", cycle: "Revenue cycle", targets: ["Revenue"] },
    ];
    const rows = [
      { account: "1100", name: "Trade debtors", target: "Trade receivables – gross" },
      { account: "1105", name: "Debtors – other", target: "Trade receivables – gross" },
      { account: "1150", name: "Bad debt provision", target: "Trade receivables – loss allowance" },
      { account: "4000", name: "Sales", target: "Revenue" },
      { account: "9999", name: "Suspense", target: null },
    ];
    expect(noteComposition(rows, groups)).toEqual({
      notes: [
        {
          note: "Trade and other receivables",
          statement: "Statement of financial position",
          lines: [
            {
              target: "Trade receivables – gross",
              accounts: [
                { account: "1100", name: "Trade debtors" },
                { account: "1105", name: "Debtors – other" },
              ],
            },
            { target: "Trade receivables – loss allowance", accounts: [{ account: "1150", name: "Bad debt provision" }] },
          ],
        },
        { note: "Revenue", statement: "Statement of profit or loss", lines: [{ target: "Revenue", accounts: [{ account: "4000", name: "Sales" }] }] },
      ],
      unmapped: [{ account: "9999", name: "Suspense" }],
    });
  });
});

describe("the account mapping rows", () => {
  it("lists the accounts on last year's uploaded trial balance that this year's no longer has, so the opening balances can be built", async () => {
    // Northwind's non-current bank loan (2350) is wholly current by FY2026: it is on last year's TB only.
    const f = await fixture("first-year");
    const onCurrent = accountRowsFor({ currentTb: f.files.currentTb! }, f.columnMaps, {}).map((r) => r.account);
    expect(onCurrent).not.toContain("2350");
    const savedSoFar = Object.fromEntries(Object.entries(f.accountMap).filter(([a]) => onCurrent.includes(a)));

    const rows = accountRowsFor({ currentTb: f.files.currentTb!, priorYearTb: f.priorFiles.priorYearTb }, f.columnMaps, savedSoFar);

    expect(rows.find((r) => r.account === "2350")).toEqual({ account: "2350", name: "Bank loan - due after one year", target: "Bank loans (non-current)", source: "rule" });
    expect(rows.filter((r) => r.account !== "2350").every((r) => r.source === "confirmed")).toBe(true);
    expect(new Set(rows.map((r) => r.account)).size).toBe(rows.length);
    expect(rows.map((r) => r.account)).toEqual([...rows.map((r) => r.account)].sort());
  });
});
