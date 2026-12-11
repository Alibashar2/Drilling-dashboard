import { describe, expect, it } from 'vitest';
import { mergeVisibleOrder, moveItem, orderByRanks, toRanks } from './wellOrder';

const ids = (xs: { id: string }[]) => xs.map(x => x.id);
const W = ['A', 'B', 'C', 'D', 'E'].map(id => ({ id }));

describe('custom well order', () => {
  it('orders by the saved ranks', () => {
    expect(ids(orderByRanks(W, x => x.id, { C: 1000, A: 2000, E: 3000, B: 4000, D: 5000 }))).toEqual(['C', 'A', 'E', 'B', 'D']);
  });
  it('puts a newly added well (no rank) after the ranked ones without moving them', () => {
    const ranks = toRanks(['C', 'A', 'B', 'D']);
    expect(ids(orderByRanks(W, x => x.id, ranks))).toEqual(['C', 'A', 'B', 'D', 'E']);
  });
  it('ignores ranks of deleted wells', () => {
    expect(ids(orderByRanks(W.slice(0, 3), x => x.id, { GONE: 500, B: 1000, A: 2000, C: 3000 }))).toEqual(['B', 'A', 'C']);
  });
  it('with no saved order keeps the usual order', () => {
    expect(ids(orderByRanks(W, x => x.id, {}))).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
  it('rearranging the visible wells keeps filtered-out wells in their places', () => {
    // B and D are hidden by a filter; the user reverses A, C, E
    expect(mergeVisibleOrder(['A', 'B', 'C', 'D', 'E'], ['E', 'C', 'A'])).toEqual(['E', 'B', 'C', 'D', 'A']);
  });
  it('ranks are unique and spaced', () => {
    expect(toRanks(['X', 'Y', 'Z'])).toEqual({ X: 1000, Y: 2000, Z: 3000 });
  });
  it('moves one item without touching the others', () => {
    expect(moveItem(['A', 'B', 'C', 'D'], 3, 1)).toEqual(['A', 'D', 'B', 'C']);
    expect(moveItem(['A', 'B', 'C', 'D'], 0, 3)).toEqual(['B', 'C', 'D', 'A']);
  });
});
