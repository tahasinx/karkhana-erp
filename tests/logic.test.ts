import { describe, expect, it } from "vitest";
import { parseTaka, taka } from "@/lib/format";
import { daysInMonth, payFor } from "@/lib/payroll";
import { planRequirements } from "@/lib/planning";

const T = "2026-06-01";
const item = (id: number, made: boolean, free = 0, leadDays = 0, incoming: { on: string; qty: number }[] = []) => ({ id, name: `item ${id}`, made, free, leadDays, incoming });
const qtys = (steps: { itemId: number; qty: number }[]) => steps.map((s) => [s.itemId, s.qty]);

describe("planning", () => {
  it("explodes several levels and nets stock at each one", () => {
    // 1 bike = 2 wheels, 1 wheel = 36 spokes
    const plan = planRequirements([{ itemId: 1, qty: 10 }], [item(1, true, 4), item(2, true, 2), item(3, false, 100)],
      [{ productId: 1, componentId: 2, qty: 2 }, { productId: 2, componentId: 3, qty: 36 }], T, "2026-07-01");
    expect(qtys(plan.make)).toEqual([[2, 10], [1, 6]]);
    expect(qtys(plan.buy)).toEqual([[3, 260]]);
  });
  it("counts stock of a shared part once, even when it sits at two depths", () => {
    const plan = planRequirements([{ itemId: 1, qty: 1 }], [item(1, true), item(2, true), item(3, false, 5)],
      [{ productId: 1, componentId: 3, qty: 4 }, { productId: 1, componentId: 2, qty: 1 }, { productId: 2, componentId: 3, qty: 6 }], T, T);
    expect(qtys(plan.buy)).toEqual([[3, 5]]);
  });
  it("does not cover other orders' shortages when stock is over-promised", () => {
    expect(qtys(planRequirements([{ itemId: 1, qty: 3 }], [item(1, false, -7)], [], T, T).buy)).toEqual([[1, 3]]);
  });
  it("refuses a bill of materials that contains itself", () => {
    expect(() => planRequirements([{ itemId: 1, qty: 1 }], [item(1, true), item(2, true)],
      [{ productId: 1, componentId: 2, qty: 1 }, { productId: 2, componentId: 1, qty: 1 }], T, T)).toThrow(/contains itself/);
  });
  it("ignores an open order that arrives too late, and waits for one that beats a new order", () => {
    const run = (on: string) => planRequirements([{ itemId: 1, qty: 5 }], [item(1, false, 0, 10, [{ on, qty: 5 }])], [], T, "2026-06-05");
    expect(qtys(run("2026-06-20").buy)).toEqual([[1, 5]]);
    expect(run("2026-06-08").buy).toEqual([]);
    expect(run("2026-06-08").readyOn).toBe("2026-06-08");
  });
  it("adds up lead times to say when the order can be ready", () => {
    // buy 14 days, then make a part in 2, then assemble in 3
    const plan = planRequirements([{ itemId: 1, qty: 1 }], [item(1, true, 0, 3), item(2, true, 0, 2), item(3, false, 0, 14)],
      [{ productId: 1, componentId: 2, qty: 1 }, { productId: 2, componentId: 3, qty: 1 }], T, "2026-06-10");
    expect(plan.readyOn).toBe("2026-06-20");
    expect(plan.buy[0]).toMatchObject({ needBy: "2026-06-05", readyOn: "2026-06-15" });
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
