import { RuleError } from "./errors";
import { shiftDate } from "./format";
import { m } from "./i18n/message";

export type PlanItem = {
  id: number; name: string; made: boolean;
  /** Stock left after other orders and planned jobs have taken theirs. Negative when over-promised. */
  free: number;
  /** Open purchase and work orders, with the date each arrives. Those raised for this very order are its own. */
  incoming: { on: string; qty: number; own?: boolean }[];
  /** Days to make it, or days the supplier needs. */
  leadDays: number;
};
export type BomLine = { productId: number; componentId: number; qty: number };
export type Need = { itemId: number; qty: number };
export type Step = Need & { needBy: string; readyOn: string };

/**
 * Time-phased material requirements planning for one order.
 *
 * Down the bill of materials: an item is netted only after every parent that uses it, so a shared
 * part has its demand added up first. An open order counts as supply only if it arrives by the day
 * the item is needed, or no later than a new order placed today could. Supply raised for this order is
 * always its own: other orders' shortages cannot eat into it, so planning twice never doubles anything.
 *
 * Back up: from the dates parts are ready, work out when the finished goods can be.
 */
export function planRequirements(demand: Need[], items: PlanItem[], bom: BomLine[], today: string, due: string) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const children = Map.groupBy(bom, (l) => l.productId);
  const level = new Map<number, number>();
  const get = (id: number) => {
    const item = byId.get(id);
    if (!item) throw new RuleError("The bill of materials points to an item that no longer exists.");
    return item;
  };
  const visit = (id: number, depth: number, path: number[]) => {
    if (path.includes(id)) throw new RuleError(m("The bill of materials for {item} contains itself. Fix it before planning.", { item: get(id).name }));
    if (depth > (level.get(id) ?? -1)) level.set(id, depth);
    for (const line of children.get(id) ?? []) visit(line.componentId, depth + 1, [...path, id]);
  };
  for (const need of demand) visit(need.itemId, 0, []);

  const longest = new Map<number, number>();
  const fullLead = (id: number): number => {
    const known = longest.get(id);
    if (known !== undefined) return known;
    const item = get(id);
    const parts = item.made ? Math.max(0, ...(children.get(id) ?? []).map((l) => fullLead(l.componentId))) : 0;
    longest.set(id, item.leadDays + parts);
    return item.leadDays + parts;
  };
  const earlier = (a: string | undefined, b: string) => (a === undefined || b < a ? b : a);
  const later = (a: string, b: string) => (a > b ? a : b);

  const gross = new Map<number, number>();
  const needBy = new Map<number, string>();
  const ask = (id: number, qty: number, by: string) => {
    gross.set(id, (gross.get(id) ?? 0) + qty);
    needBy.set(id, earlier(needBy.get(id), by));
  };
  for (const need of demand) ask(need.itemId, need.qty, due);

  const down = [...level].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const short = new Map<number, number>();
  const ready = new Map<number, string>();
  for (const id of down) {
    const wanted = gross.get(id) ?? 0;
    ready.set(id, today);
    if (wanted === 0) continue;
    const item = get(id);
    const by = needBy.get(id)!;
    const cutoff = later(by, shiftDate(today, fullLead(id)));
    const soonest = (list: PlanItem["incoming"]) => list.toSorted((x, y) => (x.on < y.on ? -1 : 1));
    let have = 0;
    for (const supply of soonest(item.incoming.filter((s) => s.own))) {
      if (have >= wanted) break;
      have += supply.qty;
      ready.set(id, later(ready.get(id)!, supply.on));
    }
    let pool = item.free;
    for (const supply of soonest(item.incoming.filter((s) => !s.own && s.on <= cutoff))) {
      if (have + Math.max(0, pool) >= wanted) break;
      pool += supply.qty;
      if (pool > 0) ready.set(id, later(ready.get(id)!, supply.on));
    }
    have += Math.max(0, pool);
    const missing = wanted - have;
    if (missing <= 0) continue;
    short.set(id, missing);
    if (item.made) for (const line of children.get(id) ?? []) ask(line.componentId, line.qty * missing, shiftDate(by, -item.leadDays));
  }

  const make: Step[] = [], buy: Step[] = [];
  for (const id of down.toReversed()) {
    const qty = short.get(id);
    if (!qty) continue;
    const item = get(id);
    const start = item.made ? (children.get(id) ?? []).reduce((d, l) => later(d, ready.get(l.componentId)!), today) : today;
    const readyOn = later(ready.get(id)!, shiftDate(start, item.leadDays));
    ready.set(id, readyOn);
    (item.made ? make : buy).push({ itemId: id, qty, needBy: needBy.get(id)!, readyOn });
  }
  return { make, buy, readyOn: demand.reduce((d, n) => later(d, ready.get(n.itemId)!), today) };
}
