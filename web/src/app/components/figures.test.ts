import { describe, expect, it } from "vitest";
import { amount, noteAnchor, percent, ratioValue } from "./figures";

describe("amount", () => {
  it("shows thousands separators and negatives in brackets", () => {
    expect(amount(1234567)).toBe("1,234,567");
    expect(amount(-18000)).toBe("(18,000)");
  });
  it("shows nil as a dash and a missing figure as an em dash", () => {
    expect(amount(0)).toBe("–");
    expect(amount(null)).toBe("—");
    expect(amount(undefined)).toBe("—");
  });
  it("presents in thousands when asked", () => {
    expect(amount(1250000, 1000)).toBe("1,250");
    expect(amount(-18000, 1000)).toBe("(18)");
  });
  it("rounds stray cents to the unit", () => {
    expect(amount(999.6)).toBe("1,000");
  });
});

describe("percent and ratios", () => {
  it("formats percentages with brackets for decreases", () => {
    expect(percent(12.04)).toBe("12.0%");
    expect(percent(-3.5)).toBe("(3.5%)");
    expect(percent(null)).toBe("n/a");
  });
  it("formats each ratio unit", () => {
    expect(ratioValue({ unit: "percent", value: 12.345 })).toBe("12.3%");
    expect(ratioValue({ unit: "days", value: 45.4 })).toBe("45 days");
    expect(ratioValue({ unit: "times", value: 1.84 })).toBe("1.8×");
    expect(ratioValue({ unit: "days", value: null })).toBe("—");
  });
});

describe("noteAnchor", () => {
  it("slugs a note key", () => {
    expect(noteAnchor("Trade and other receivables")).toBe("note-trade-and-other-receivables");
    expect(noteAnchor("Property, plant and equipment")).toBe("note-property-plant-and-equipment");
  });
});
