// Custom display order of the Historical Wells list. Each well keeps a stable rank (not its array index); wells without a
// rank (added later) follow the ranked ones in their usual order; ranks of deleted wells are simply ignored.
export type Ranks = Record<string, number>;
export const WELL_ORDER_KEY = 'well_order';

/** Items in custom order: ranked ones by rank, then the unranked ones in their incoming order. */
export function orderByRanks<T>(items: T[], id: (x: T) => string, ranks: Ranks): T[] {
  const pos = new Map(items.map((x, i) => [id(x), i]));
  return [...items].sort((a, b) => {
    const ra = ranks[id(a)], rb = ranks[id(b)];
    if (ra != null && rb != null) return ra - rb || pos.get(id(a))! - pos.get(id(b))!;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return pos.get(id(a))! - pos.get(id(b))!;
  });
}

/** The full order after rearranging only the visible wells: hidden (filtered-out) wells keep their places. */
export function mergeVisibleOrder(fullIds: string[], visibleInNewOrder: string[]): string[] {
  const visible = new Set(visibleInNewOrder);
  let k = 0;
  return fullIds.map(id => (visible.has(id) ? visibleInNewOrder[k++] : id));
}

/** Stable, evenly spaced, unique ranks for a full order. */
export const toRanks = (ids: string[]): Ranks => Object.fromEntries(ids.map((id, i) => [id, (i + 1) * 1000]));

/** A copy of the list with one item moved from one position to another. */
export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const out = [...arr];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}
