// The comparison logs open on a depth window at a readable scale instead of squeezing the whole well into the chart.
import { describe, expect, it } from 'vitest';
import { defaultWindow, logScale } from './ParamChart';

describe('default depth window of a comparison log', () => {
  it('starts at the top of the data and shows about 5 ft (1.5 m) per pixel', () => {
    expect(logScale('depth', 'ft')).toBe(5);
    expect(logScale('depth', 'm')).toBe(1.5);
    expect(defaultWindow([184, 12946], 552, logScale('depth', 'ft'))).toEqual({ startValue: 184, endValue: 184 + 552 * 5 });
  });
  it('never runs past the deepest record, so a short well is shown whole', () => {
    expect(defaultWindow([0, 1200], 552, 5)).toEqual({ startValue: 0, endValue: 1200 });
  });
  it('uses a minimum height while the chart is not laid out yet', () => {
    expect(defaultWindow([0, 10000], 0, 5).endValue).toBe(600);
  });
});
