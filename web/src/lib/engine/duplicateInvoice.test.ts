import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { editWorkbook, fixture, run } from "./test-support";

describe("the duplicate-invoice check", () => {
  it("flags a credit sale posted twice with the same description and amount, naming both entries", async () => {
    const f = await fixture("clean");
    const journals = [
      editWorkbook(f.files.journals![0], (wb) => {
        const ws = wb.Sheets["Journal lines"];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
        const copy = rows.filter((r) => String(r[4]).startsWith("Invoice INV-1010 "));
        XLSX.utils.sheet_add_aoa(ws, copy.map((r) => ["JE9999", ...r.slice(1)]), { origin: -1 });
      }),
    ];
    const result = await run(f, { files: { ...f.files, journals } });
    const dup = result.judgementFlags.filter((j) => j.kind === "duplicate-invoice");

    expect(dup).toHaveLength(1);
    expect(dup[0].description).toMatch(/Invoice INV-1010 .* 2 times \(entries JE\d{4}, JE9999\)/);
    expect(dup[0].difference).toBeGreaterThan(0);
    expect(dup[0].difference).toBe(dup[0].expected);
  });

  it("raises nothing on Harbour's or Bayside's books, where every invoice is posted once", async () => {
    for (const v of ["clean", "messy"] as const) {
      const result = await run(await fixture(v));
      expect(result.judgementFlags.filter((j) => j.kind === "duplicate-invoice")).toEqual([]);
    }
  });
});
