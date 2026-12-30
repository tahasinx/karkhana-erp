import { describe, expect, it } from "vitest";
import { parseTaka, taka } from "@/lib/format";
import { daysInMonth, payFor } from "@/lib/payroll";
import { planRequirements } from "@/lib/planning";

const item = (id: number, made: boolean, available = 0) => ({ id, name: `item ${id}`, made, available });

describe("planning", () => {
  it("explodes several levels and nets stock at each one", () => {
    // 1 bike = 2 wheels, 1 wheel = 36 spokes
    const plan = planRequirements([{ itemId: 1, qty: 10 }], [item(1, true, 4), item(2, true, 2), item(3, false, 100)],
      [{ productId: 1, componentId: 2, qty: 2 }, { productId: 2, componentId: 3, qty: 36 }]);
    expect(plan.make).toEqual([{ itemId: 2, qty: 10 }, { itemId: 1, qty: 6 }]);
    expect(plan.buy).toEqual([{ itemId: 3, qty: 260 }]);
  });
  it("counts stock of a shared part once, even when it sits at two depths", () => {
    // tube is used by the bike directly and by its frame
    const plan = planRequirements([{ itemId: 1, qty: 1 }], [item(1, true), item(2, true), item(3, false, 5)],
      [{ productId: 1, componentId: 3, qty: 4 }, { productId: 1, componentId: 2, qty: 1 }, { productId: 2, componentId: 3, qty: 6 }]);
    expect(plan.buy).toEqual([{ itemId: 3, qty: 5 }]);
  });
  it("does not cover other orders' shortages when stock is over-promised", () => {
    expect(planRequirements([{ itemId: 1, qty: 3 }], [item(1, false, -7)], []).buy).toEqual([{ itemId: 1, qty: 3 }]);
  });
  it("refuses a bill of materials that contains itself", () => {
    expect(() => planRequirements([{ itemId: 1, qty: 1 }], [item(1, true), item(2, true)],
      [{ productId: 1, componentId: 2, qty: 1 }, { productId: 2, componentId: 1, qty: 1 }])).toThrow(/contains itself/);
  });
});

describe("payroll", () => {
  it("counts overlapping leave once and only inside the month", () => {
    expect(daysInMonth([{ from: "2026-01-30", to: "2026-02-03" }, { from: "2026-02-02", to: "2026-02-04" }], "2026-02")).toBe(4);
  });
  it("never deducts more than the salary", () => {
    expect(payFor(3_000_000, 31, 31)).toEqual({ gross: 3_000_000, deduction: 3_000_000, net: 0 });
  });
});

describe("money", () => {
  it("formats and parses without floating point", () => {
    expect(taka(12_345_678_90)).toBe("৳1,23,45,678.90");
    expect(taka(-5_00)).toBe("−৳5");
    expect(parseTaka("1,250.5")).toBe(125_050);
    expect(parseTaka("0.29")).toBe(29);
    for (const bad of ["", "-5", "1.234", "abc", "1e9"]) expect(parseTaka(bad)).toBeNull();
  });
});
