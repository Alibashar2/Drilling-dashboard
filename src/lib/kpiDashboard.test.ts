// KPI Dashboard calculations: sections and formations come only from the data, aggregates are weighted, every exclusion has
// a reason, and nothing is calculated when the data does not support it.
import { describe, expect, it } from 'vitest';
import { prepareRecords } from './kpi';
import { bopEvents, cards, NO_FILTERS, ropPerFormation, ropPerSection, tripInterval, tripOps, tripRows, wellFormations, wellSections, type WellData } from './kpiDashboard';
import type { DrillingRecord, HoleSection, Operation, Well } from './types';

const M = 3.280839895;
const well = (id: string): Well => ({ id, well_code: id, name: id, field: null, location: null, well_type: 'Vertical', status: 'completed', spud_date: null, planned_completion_date: null,
  completion_date: null, target_depth_ft: null, hole_size_in: null, source_depth_unit: 'm', is_demo: false, notes: null });
const rec = (ts: string, hole: number, size: number | null, fm: string | null, src: string, act = 'ROT', npt = 0) =>
  ({ ts, hole_depth_ft: hole, md_ft: hole, hole_size_in: size, formation_name: fm, activity_code: act, npt_hours: npt, source_ref: src } as unknown as DrillingRecord);
let seq = 0;
const op = (code: string, start: string, end: string, text: string, over: Partial<Operation> = {}): Operation => ({
  id: `o${++seq}`, well_id: 'W', seq, type_code: code, category: '', start_at: start, end_at: end, duration_h: (Date.parse(end) - Date.parse(start)) / 3600000,
  start_md_ft: null, end_md_ft: null, hole_size_in: 17.5, bha_run_id: null, casing_string_id: null, description: code, text, task_raw: null, phase_raw: null, steps: [],
  status: 'completed', is_npt: false, npt_category: null, basis: 'task code', confidence: 0.9, source_ref: `S!Q${seq}`, original_type_code: null, corrected_by: null, corrected_at: null, ...over,
});
const section = (no: number, size: number): HoleSection => ({ id: `s${no}`, well_id: 'W', section_no: no, hole_size_in: size, bit_sizes_in: [], bit_types: [], casing_od_in: null, casing_kind: null,
  shoe_md_ft: null, top_md_ft: null, bottom_md_ft: null, formations: [], bha_runs: [], tools_count: 0, drill_start: null, drill_end: null, start_at: null, end_at: null, duration_h: null, avg_rop_fph: null, npt_hours: null, source_ref: null });

// as the report reader stores them: a record starts a time step and carries the depth reached at the end of that step.
// 17-1/2" section (Rus): entry A 100 ft in 1 h, entry B 600 ft in 2 h, entry C no new hole; 8-1/2" section (Mishrif): entry E
// 200 ft with one of its two hours NPT
const recs = prepareRecords([
  rec('2024-12-31T23:00:00Z', 1000, 17.5, 'Rus', 'Z', 'OTH'),
  rec('2025-01-01T00:00:00Z', 1100, 17.5, 'Rus', 'A'),
  rec('2025-01-01T01:00:00Z', 1400, 17.5, 'Rus', 'B'), rec('2025-01-01T02:00:00Z', 1700, 17.5, 'Rus', 'B'),
  rec('2025-01-01T03:00:00Z', 1700, 17.5, 'Rus', 'C'),
  rec('2025-01-01T04:00:00Z', 1700, null, null, 'D', 'TRP'),
  rec('2025-01-01T05:00:00Z', 1800, 8.5, 'Mishrif', 'E', 'ROT', 1), rec('2025-01-01T06:00:00Z', 1900, 8.5, 'Mishrif', 'E'),
  rec('2025-01-01T07:00:00Z', 1900, 8.5, 'Mishrif', 'F', 'OTH'),
]);
const run1 = { id: 'r1', well_id: 'W', run_no: 1, bha_type: 'Motor', hole_size_in: 17.5 } as never;
const eq = {
  sections: [section(1, 17.5), section(2, 8.5)], runs: [run1], tools: [], cementing: [], casings: [{ id: 'c1', od_in: 13.375 }] as never,
  operations: [
    op('TRIP_OUT', '2025-01-02T00:00:00Z', '2025-01-02T02:00:00Z', 'POOH 17-1/2" Motor BHA from 500 m to 200 m. - Monitored well.', { bha_run_id: 'r1' }),
    op('TRIP_IN', '2025-01-02T02:00:00Z', '2025-01-02T03:00:00Z', 'RIH 17-1/2" BHA from 200 m to 500 m.', { bha_run_id: 'r1' }),
    op('TRIP_IN', '2025-01-02T03:00:00Z', '2025-01-02T04:00:00Z', 'RIH from 500 m to 300 m.', { bha_run_id: 'r1' }),        // direction contradicts "trip in"
    op('TRIP_OUT', '2025-01-02T04:00:00Z', '2025-01-02T05:00:00Z', 'POOH to 100 m.'),                                    // no start depth
    op('TRIP_OUT', '2025-01-02T05:00:00Z', '2025-01-02T06:00:00Z', 'POOH cement stinger from 300 m to surface.'),                // no BHA run
    op('TRIP_IN', '2025-01-02T06:00:00Z', '2025-01-02T07:00:00Z', 'RIH from 0 m to 400 m.', { bha_run_id: 'r1', is_npt: true }),
    op('CSG_RUN', '2025-01-03T00:00:00Z', '2025-01-03T01:00:00Z', 'R/U casing running equipment.', { casing_string_id: 'c1' }),
    op('CSG_RUN', '2025-01-03T01:00:00Z', '2025-01-03T05:00:00Z', 'RIH 13-3/8" CSG from surface to 500 m.', { casing_string_id: 'c1' }),
    op('CSG_RUN', '2025-01-03T05:00:00Z', '2025-01-03T07:00:00Z', 'Continued RIH 13-3/8" casing from 500 m to 9000 m.', { casing_string_id: 'c1' }),   // deeper than the well
    op('BOP_INST', '2025-01-04T00:00:00Z', '2025-01-04T02:00:00Z', 'N/U 13-5/8" 10K BOP stack.'),
    op('BOP_INST', '2025-01-04T02:00:00Z', '2025-01-04T03:30:00Z', 'Cont. N/U BOP, connect lines.', { hole_size_in: 8.5 }),
    op('BOP_TEST', '2025-01-04T03:30:00Z', '2025-01-04T05:00:00Z', 'Test BOP.'),
  ],
};
const W: WellData = { well: well('W'), recs, eq };
const F = NO_FILTERS;

describe('sections and formations come only from the well data', () => {
  it('lists the recorded hole sizes and formation names, nothing else', () => {
    expect(wellSections(W).map(s => [s.sectionNo, s.holeSize])).toEqual([[1, 17.5], [2, 8.5]]);
    expect(wellFormations(W)).toEqual(['Rus', 'Mishrif']);
    expect(wellSections({ well: well('X'), recs: [], eq: { ...eq, sections: [], operations: [] } })).toEqual([]);
  });
});

describe('ROP', () => {
  it('per section = footage ÷ on-bottom time, NPT and non-drilling records excluded, entries without footage reported', () => {
    const [s1, s2] = ropPerSection([W], F);
    expect([s1.holeSize, s1.sectionNo, s1.footage, s1.hours, s1.rop, s1.n]).toEqual([17.5, 1, 700, 3, 700 / 3, 2]);
    expect([s1.min, s1.max]).toEqual([100, 300]);                         // interval-average ROP of entries A and B
    expect(s1.calc.excluded.map(e => e.reason)).toEqual([expect.stringContaining('footage 0')]);
    expect([s2.holeSize, s2.footage, s2.hours]).toEqual([8.5, 200, 1]);   // one of the two hours of entry E was NPT
  });
  it('per formation uses the recorded names and keeps their depth interval', () => {
    const rows = ropPerFormation([W], F);
    expect(rows.map(r => [r.formation, r.top, r.bottom, r.sections])).toEqual([['Rus', 1000, 1700, [17.5]], ['Mishrif', 1700, 1900, [8.5]]]);
  });
  it('filters by an actual section or formation', () => {
    expect(ropPerSection([W], { ...F, holeSize: 8.5 }).map(r => r.holeSize)).toEqual([8.5]);
    expect(ropPerFormation([W], { ...F, formation: 'Rus' }).map(r => r.formation)).toEqual(['Rus']);
  });
});

describe('tripped distance is read from the entry text', () => {
  it('reads "from … to …" and "from surface to …", and nothing else', () => {
    expect(tripInterval('POOH 23" BHA on DP from 601 m to 257 m (Top of BHA).', 'm')).toMatchObject({ from: 601 * M, to: 257 * M });
    expect(tripInterval('RIH 18-5/8" CSG (94.5#, J-55) from surface to 608 m.', 'm')).toMatchObject({ from: 0, to: 608 * M });
    expect(tripInterval('RIH 5-1/2" DP f/ 286 m t/ 500 m.', 'm')).toMatchObject({ from: 286 * M, to: 500 * M });
    expect(tripInterval('POOH 23" BHA from 51 m to surface.', 'm')).toMatchObject({ from: 51 * M, to: 0 });
    expect(tripInterval('RIH 18-5/8" CSG to 490m.', 'm')).toBeNull();
    expect(tripInterval('R/U casing running equipment.', 'm')).toBeNull();
  });
});

describe('BHA and casing tripping speed', () => {
  it('keeps only trips with both depths, a matching direction, no NPT and a valid depth, each with its reason', () => {
    const { ops, excluded } = tripOps(W, 'bha', F);
    expect(ops.map(o => [o.type, o.bhaRunNo, Math.round(o.distance)])).toEqual([['POOH', 1, Math.round(300 * M)], ['RIH', 1, Math.round(300 * M)], ['POOH', null, Math.round(300 * M)]]);
    expect(excluded.map(e => e.reason)).toEqual([expect.stringContaining('contradict'), expect.stringContaining('both the start and the end'), expect.stringContaining('NPT')]);
  });
  it('one row per BHA run and trip type; an unlinked trip is "BHA Not Identified"', () => {
    const rows = tripRows([W], 'bha', F);
    expect(rows.map(r => [r.bhaRunNo, r.type, r.n])).toEqual([[1, 'POOH', 1], [1, 'RIH', 1], [null, 'POOH', 1]]);
    expect(rows[0].speed).toBeCloseTo((300 * M) / 2);
  });
  it('casing speed per recorded section and casing size; equipment rig-up and impossible depths are excluded', () => {
    const [r] = tripRows([W], 'casing', F);
    expect([r.type, r.holeSize, r.casingOd, r.n]).toEqual(['Casing Running', 17.5, 13.375, 1]);
    expect(r.speed).toBeCloseTo((500 * M) / 4);
    expect(tripOps(W, 'casing', F).excluded.map(e => e.reason)).toEqual([expect.stringContaining('both the start'), expect.stringContaining('deeper than the well')]);
  });
});

describe('BOP nipple up / down', () => {
  it('joins consecutive N/U entries into one event: duration = last end − first start', () => {
    const ev = bopEvents([W], F);
    expect(ev.map(e => [e.type, e.hours, e.n, e.config])).toEqual([['N/U', 3.5, 2, '13-5/8" 10K BOP stack']]);
  });
  it('reports N/D as insufficient data when the well has no nipple-down entry', () => {
    const cs = cards([W], ropPerSection([W], F), tripRows([W], 'casing', F), tripRows([W], 'bha', F), bopEvents([W], F));
    expect(cs.find(c => c.key === 'nd')).toMatchObject({ value: null, status: 'Insufficient Data' });
    expect(cs.find(c => c.key === 'nu')).toMatchObject({ value: 3.5, wells: 1, records: 2 });
  });
});

describe('aggregates are weighted, never an average of averages', () => {
  it('overall ROP = total footage ÷ total time', () => {
    const rows = ropPerSection([W], F);
    const card = cards([W], rows, [], [], []).find(c => c.key === 'rop')!;
    expect(card.value).toBeCloseTo(900 / 4);                    // (700 + 200) ft / (3 + 1) h, not the mean of 233.3 and 200
    expect(card.value).not.toBeCloseTo((700 / 3 + 200) / 2);
  });
  it('the BHA card ignores trips without an identified run', () => {
    const card = cards([W], [], [], tripRows([W], 'bha', F), []).find(c => c.key === 'bha')!;
    expect(card.records).toBe(2);
    expect(card.value).toBeCloseTo((600 * M) / 3);
  });
});
