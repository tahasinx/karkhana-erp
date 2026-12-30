import { RuleError } from "./errors";

export type PlanItem = { id: number; name: string; made: boolean; available: number };
export type BomLine = { productId: number; componentId: number; qty: number };
export type Need = { itemId: number; qty: number };

/**
 * Material requirements planning for one order.
 *
 * Works down the bill of materials level by level. An item is only netted against stock once
 * every parent that uses it has been handled, so a part shared by several assemblies has its
 * demand added up first and its stock counted once.
 */
export function planRequirements(demand: Need[], items: PlanItem[], bom: BomLine[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const children = Map.groupBy(bom, (l) => l.productId);
  const level = new Map<number, number>();

  const visit = (id: number, depth: number, path: number[]) => {
    if (path.includes(id)) {
      throw new RuleError(`The bill of materials for ${byId.get(id)?.name ?? "an item"} contains itself. Fix it before planning.`);
    }
    if (depth > (level.get(id) ?? -1)) level.set(id, depth);
    for (const line of children.get(id) ?? []) visit(line.componentId, depth + 1, [...path, id]);
  };
  for (const need of demand) visit(need.itemId, 0, []);

  const gross = new Map<number, number>();
  const add = (id: number, qty: number) => gross.set(id, (gross.get(id) ?? 0) + qty);
  for (const need of demand) add(need.itemId, need.qty);

  const make: Need[] = [];
  const buy: Need[] = [];
  for (const [id] of [...level].sort((a, b) => a[1] - b[1])) {
    const item = byId.get(id);
    if (!item) throw new RuleError("The bill of materials points to an item that no longer exists.");
    const short = (gross.get(id) ?? 0) - Math.max(0, item.available);
    if (short <= 0) continue;
    if (item.made) {
      make.push({ itemId: id, qty: short });
      for (const line of children.get(id) ?? []) add(line.componentId, line.qty * short);
    } else {
      buy.push({ itemId: id, qty: short });
    }
  }
  // Sub-assemblies come first because the finished product needs them.
  return { make: make.reverse(), buy };
}
