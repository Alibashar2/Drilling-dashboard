import { describe, expect, it } from 'vitest';
import { toggleOption } from './ui';

describe('multi-select (empty = all)', () => {
  const all = ['a', 'b', 'c'];
  it('from "all", choosing one selects only that one', () => expect(toggleOption(all, [], 'b')).toEqual(['b']));
  it('adds further options, in list order', () => expect(toggleOption(all, ['c'], 'a')).toEqual(['a', 'c']));
  it('removes an option', () => expect(toggleOption(all, ['a', 'c'], 'a')).toEqual(['c']));
  it('removing the last one means all again', () => expect(toggleOption(all, ['c'], 'c')).toEqual([]));
  it('choosing every option means all', () => expect(toggleOption(all, ['a', 'c'], 'b')).toEqual([]));
  it('the only option is the same as all', () => expect(toggleOption(['a'], [], 'a')).toEqual([]));
});
