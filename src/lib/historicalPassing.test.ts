// Historical offset warnings: a problem leaves the active list once the well has passed it (on a valid depth comparison),
// comes back when the replay moves above it, and the closest problem is listed first.
import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_CONFIG, matchProblems, type CurrentContext, type HistProblem } from './matching';
import type { DrillingProblem, Well } from './types';

const well = (id: string): Well => ({ id, well_code: id, name: `Well ${id}`, field: null, location: null, well_type: 'Vertical', status: 'completed', spud_date: null,
  planned_completion_date: null, completion_date: null, target_depth_ft: null, hole_size_in: 8.5, source_depth_unit: 'ft', is_demo: false, notes: null });
const prob = (id: string, md: number, over: Partial<DrillingProblem> = {}): DrillingProblem => ({
  id, problem_code: id, well_id: 'A', occurred_at: null, md_top_ft: md, md_bottom_ft: null, tvd_ft: null, formation_id: null, formation_name: null,
  hole_size_in: 8.5, bha_number: null, activity_code: null, category_id: id, description: '', observed_params: null, root_cause: null, npt_hours: 0,
  severity: 'medium', status: 'confirmed', source: 'manual', notes: null, lessons_learned: null, ...over,
});
const ctx = (md: number, over: Partial<CurrentContext> = {}): CurrentContext => ({
  wellId: 'B', md, tvd: null, formation: null, upcoming: [], holeSize: 8.5, wellType: 'Vertical', activity: null, bha: null, mudWeight: null, params: {}, ...over,
});
const canon = (n: string | null | undefined) => (n ? n.toLowerCase() : null);
const H = (p: DrillingProblem, formationTopMd: number | null = null): HistProblem => ({ problem: p, well: well(p.well_id), categoryName: p.id, formationTopMd });
const ids = (c: CurrentContext, hs: HistProblem[], cfg = { ...DEFAULT_ALERT_CONFIG, earlyFt: 1000 }) => matchProblems(c, hs, cfg, canon, 3).matches.map(m => m.problem.id);

describe('historical warnings follow the simulation depth', () => {
  const lost = H(prob('Lost Circulation', 8500));
  it('appears while approaching, stays at its depth and leaves once passed', () => {
    expect(ids(ctx(8300), [lost])).toEqual(['Lost Circulation']);
    expect(ids(ctx(8450), [lost])).toEqual(['Lost Circulation']);
    expect(ids(ctx(8500), [lost])).toEqual(['Lost Circulation']);   // at the problem depth
    expect(ids(ctx(8510), [lost])).toEqual([]);                      // passed: no longer an active warning
  });
  it('comes back when the replay moves above it again (nothing is dismissed)', () => {
    expect(ids(ctx(8510), [lost])).toEqual([]);
    expect(ids(ctx(8400), [lost])).toEqual(['Lost Circulation']);
  });
  it('stays while the bit is inside the reported problem interval', () => {
    const iv = H(prob('Pack-Off', 8500, { md_bottom_ft: 8600 }));
    expect(ids(ctx(8590), [iv])).toEqual(['Pack-Off']);
    expect(ids(ctx(8601), [iv])).toEqual([]);
  });
  it('lists the closest problem first and never a passed one', () => {
    const hs = [H(prob('Pack-Off', 9100)), H(prob('Tight Hole', 7500)), H(prob('Stuck Pipe', 8600)), H(prob('Lost Circulation', 8350))];
    expect(ids(ctx(8200), hs)).toEqual(['Lost Circulation', 'Stuck Pipe', 'Pack-Off']);   // 150, 400, 900 ft; Tight Hole (7,500 ft) is passed
  });
  it('orders equal distances by the existing relevance (proximity level first)', () => {
    const r = matchProblems(ctx(8000), [H(prob('a', 8300)), H(prob('b', 8300, { well_id: 'C' }))], { ...DEFAULT_ALERT_CONFIG, earlyFt: 1000 }, canon, 3);
    expect(r.matches.map(m => m.gapFt)).toEqual([300, 300]);
    expect(r.panelColor).toBe('yellow');
  });
});

describe('only valid depth comparisons decide that a problem was passed', () => {
  const cfgTvd = { ...DEFAULT_ALERT_CONFIG, depthBasis: 'tvd' as const, earlyFt: 1000 };
  it('compares TVD with TVD when both wells have it, and never MD with TVD', () => {
    // deviated current well: MD 9,000 is only 7,900 TVD; the historical problem was at 8,000 TVD (8,600 MD)
    const p = H(prob('Stuck Pipe', 8600, { tvd_ft: 8000 }));
    const m = matchProblems(ctx(9000, { tvd: 7900 }), [p], cfgTvd, canon, 3).matches;
    expect(m.map(x => [x.problem.id, x.depthBasis, x.distanceFt])).toEqual([['Stuck Pipe', 'tvd', 100]]);   // still 100 ft ahead in TVD
    expect(matchProblems(ctx(9000, { tvd: 8050 }), [p], cfgTvd, canon, 3).matches).toHaveLength(0);              // passed in TVD
    // historical problem without TVD: MD is compared with MD (the current TVD is not used against an MD value)
    const noTvd = H(prob('Tight Hole', 9100));
    expect(matchProblems(ctx(9000, { tvd: 7900 }), [noTvd], cfgTvd, canon, 3).matches[0].depthBasis).toBe('md');
    expect(matchProblems(ctx(9150, { tvd: 8000 }), [noTvd], cfgTvd, canon, 3).matches).toHaveLength(0);
  });
  it('aligns the two wells on the top of a shared formation before deciding', () => {
    // the problem was 100 ft into Mishrif in well A (top 8,400); here Mishrif starts deeper, at 8,700
    const p = H(prob('Lost Circulation', 8500, { formation_name: 'Mishrif' }), 8400);
    const here = (md: number) => ctx(md, { formation: 'Mishrif', formationTopMd: 8700 });
    const at8750 = matchProblems(here(8750), [p], DEFAULT_ALERT_CONFIG, canon, 3).matches;
    expect(at8750.map(m => [m.problem.id, m.alignedFt, m.gapFt])).toEqual([['Lost Circulation', 50, 50]]);   // 8,500 MD numerically passed, but 50 ft ahead in the formation
    expect(matchProblems(here(8801), [p], DEFAULT_ALERT_CONFIG, canon, 3).matches).toHaveLength(0);           // 101 ft into Mishrif: passed
  });
  it('keeps a problem of the formation being drilled when a formation top is unknown', () => {
    const p = H(prob('Lost Circulation', 8500, { formation_name: 'Mishrif' }));
    expect(ids(ctx(8900, { formation: 'Mishrif' }), [p])).toEqual(['Lost Circulation']);
  });
  it('keeps a problem whose formation is still ahead, and drops one whose formation was drilled through', () => {
    const ahead = H(prob('Seepage', 8100, { formation_name: 'Mauddud' }));
    expect(ids(ctx(8300, { formation: 'Ahmadi', upcoming: [{ name: 'Mauddud', topMd: 8600 }] }), [ahead])).toEqual(['Seepage']);
    const left = H(prob('Tight Hole', 8800, { formation_name: 'Rus' }));
    expect(ids(ctx(8600, { formation: 'Mishrif', drilledFormations: ['Rus', 'Mishrif'] }), [left])).toEqual([]);   // 200 ft ahead in MD, but Rus is behind
    expect(ids(ctx(8600, { formation: 'Mishrif', drilledFormations: [] }), [left])).toEqual(['Tight Hole']);
  });
  it('formation matching still raises a warning far from the historical depth', () => {
    const p = H(prob('Wellbore Instability', 9500, { formation_name: 'Nahr Umr' }));
    expect(ids(ctx(6000, { formation: 'Nahr Umr' }), [p])).toEqual(['Wellbore Instability']);
  });
  it('never modifies the historical problem records', () => {
    const p = prob('Lost Circulation', 8500, { formation_name: 'Mishrif' });
    const copy = JSON.stringify(p);
    matchProblems(ctx(8900, { formation: 'Mishrif', formationTopMd: 8700 }), [H(p, 8400)], DEFAULT_ALERT_CONFIG, canon, 3);
    expect(JSON.stringify(p)).toBe(copy);
  });
});
