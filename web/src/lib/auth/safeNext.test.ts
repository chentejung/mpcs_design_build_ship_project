import { describe, expect, it } from "vitest";
import { safeNext } from "./safeNext";

const origin = "https://workbench.example";

describe("safeNext", () => {
  it("keeps a path on this site", () => {
    expect(safeNext("/update-password", origin)).toBe("/update-password");
    expect(safeNext("/engagements/abc/results?run=2", origin)).toBe("/engagements/abc/results?run=2");
  });

  it("sends anything that could leave the site to the home page", () => {
    for (const next of ["//evil.example", "/\\evil.example", "\\\\evil.example", "https://evil.example/x", "/%5Cevil.example", "javascript:alert(1)", "", null]) {
      expect(safeNext(next, origin)).toBe("/");
    }
  });
});
