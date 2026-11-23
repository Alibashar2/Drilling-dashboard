// Hole-section filter of the simulation: sections come from the well's own data, the jump goes to the section's recorded
// start (not to the moment the well reached its top depth), and an unknown start is reported instead of guessed.
import { describe, expect, it } from 'vitest';
import { prepareRecords } from './kpi';
import { sectionKeyAt, sectionStartIndex, wellSectionStarts } from './simContext';
import type { DrillingRecord, HoleSection, WellSection } from './types';

const rec = (ts: string, hole: number, size: number | null, activity = 'ROT') =>
  ({ ts, hole_depth_ft: hole, md_ft: hole, hole_size_in: size, activity_code: activity, npt_hours: null, source_ref: `R@${ts}` } as unknown as DrillingRecord);
const hs = (no: number, size: number, start: string | null, top: number, bottom: number): HoleSection => ({
  id: `s${no}`, well_id: 'w', section_no: no, hole_size_in: size, bit_sizes_in: [], bit_types: [], casing_od_in: null, casing_kind: null, shoe_md_ft: null,
  top_md_ft: top, bottom_md_ft: bottom, formations: [], bha_runs: [], tools_count: 0, drill_start: null, drill_end: null, start_at: start, end_at: null, duration_h: null,
  avg_rop_fph: null, npt_hours: null, source_ref: `Sheet!Q${no}`,
});

describe('hole sections of the selected well', () => {
  const recs = prepareRecords([
    rec('2025-08-09T15:00:00Z', 100, 23), rec('2025-08-09T18:00:00Z', 600, 23),
    rec('2025-08-10T06:00:00Z', 600, 17.5, 'TRP'),   // making up the 17-1/2" BHA: the section has begun, no new hole yet
    rec('2025-08-10T09:00:00Z', 610, 17.5), rec('2025-08-11T09:00:00Z', 1900, 17.5),
  ]);
  it('uses the recorded section start of the report (first operation), not the first new hole', () => {
    const list = wellSectionStarts([hs(2, 17.5, '2025-08-10T06:00:00.000Z', 600, 1900), hs(1, 23, '2025-08-09T15:00:00.000Z', 0, 600)], [], recs);
    expect(list.map(s => [s.no, s.holeSize, s.basis])).toEqual([[1, 23, 'report operation'], [2, 17.5, 'report operation']]);
    const i = sectionStartIndex(list[1], recs)!;
    expect(recs[i].ts).toBe('2025-08-10T06:00:00Z');
    expect(recs[i].hole).toBe(600);
    expect(sectionKeyAt(list, recs[i].t, recs[i].hole)).toBe(list[1].key);
    expect(sectionKeyAt(list, recs[i].t - 1, recs[i].hole)).toBe(list[0].key);
  });
  it('derives the start from records only when they carry the hole size themselves', () => {
    const derived: WellSection[] = [
      { well_id: 'w', name: '23" section', hole_size_in: 23, bha_number: 1, top_md_ft: 0, bottom_md_ft: 600 },
      { well_id: 'w', name: '17.5" section', hole_size_in: 17.5, bha_number: 2, top_md_ft: 600, bottom_md_ft: 1200 },
      { well_id: 'w', name: '17.5" section', hole_size_in: 17.5, bha_number: 3, top_md_ft: 1200, bottom_md_ft: 1900 },
    ];
    const list = wellSectionStarts([], derived, recs);
    expect(list.map(s => [s.holeSize, s.topMd, s.bottomMd])).toEqual([[23, 0, 600], [17.5, 600, 1900]]);   // one entry per hole size
    expect(new Date(list[1].start!).toISOString()).toBe('2025-08-10T06:00:00.000Z');
    expect(list[1].basis).toBe('drilling record');
  });
  it('reports an unknown start instead of inventing one', () => {
    const noSize = prepareRecords([rec('2025-08-09T15:00:00Z', 100, null), rec('2025-08-09T18:00:00Z', 600, null)]);
    const list = wellSectionStarts([], [{ well_id: 'w', name: '8.5" section', hole_size_in: 8.5, bha_number: null, top_md_ft: 0, bottom_md_ft: 600 }], noSize);
    expect(list[0].start).toBeNull();
    expect(sectionStartIndex(list[0], noSize)).toBeNull();
    expect(sectionStartIndex({ ...list[0], start: Date.parse('2030-01-01T00:00:00Z') }, noSize)).toBeNull();   // after the last record
    const missing = wellSectionStarts([hs(1, 12.25, null, 0, 600)], [], noSize);
    expect(missing[0].start).toBeNull();
  });
  it('returns no sections for a well without section data', () => {
    expect(wellSectionStarts([], [], recs)).toEqual([]);
  });
});
