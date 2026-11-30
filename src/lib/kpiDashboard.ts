// KPI Dashboard: operational KPIs calculated from each well's own stored data. Nothing here is predefined or assumed:
//  - hole sections are the hole sizes recorded with the well's drilling records and operations (the report's own section
//    column), numbered as in the well's hole-section table; a record or operation without one is "Section Not Available";
//  - formations are the formation names recorded with the drilling records (original names kept);
//  - trip / casing distances are the "from ... to ..." depths written in the operation's own report text;
//  - BHA runs are the run the operation is linked to in the stored data, otherwise "BHA Not Identified";
//  - BOP nipple up / down are the operations the report itself classifies as such.
// Every figure carries its formula, the records included and the records excluded with the reason.
import { onBottom } from './kpi';
import type { Equip } from './simContext';
import type { Operation, Rec, Well } from './types';
import { analyzeNarrative, toFt } from '../import/smart/narrative';

export interface WellData { well: Well; recs: Rec[]; eq: Equip }
export interface SrcRow { label: string; t0: number | null; t1: number | null; md0: number | null; md1: number | null; values: Record<string, string | number | null>; src: string | null }
export interface Excluded { label: string; reason: string; t: number | null; src: string | null }
export interface Calc { formula: string; included: SrcRow[]; excluded: Excluded[] }
export const NA_SECTION = 'Section Not Available', NA_FORMATION = 'Formation Not Available', NA_BHA = 'BHA Not Identified';

export interface Filters {
  wellId: string | null;          // null = all wells
  holeSize: number | null;        // an actual hole size of the data (exact value)
  formation: string | null;       // an actual formation name of the data
  from: number | null; to: number | null;   // UTC ms
  casingOd: number | null; bhaRunId: string | null;
  tripType: TripType | null;
}
export const NO_FILTERS: Filters = { wellId: null, holeSize: null, formation: null, from: null, to: null, casingOd: null, bhaRunId: null, tripType: null };
export type TripType = 'RIH' | 'POOH' | 'Casing Running' | 'Casing Pulling' | 'Liner Running' | 'Liner Pulling';

const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const inRange = (t: number, f: Filters) => (f.from == null || t >= f.from) && (f.to == null || t < f.to);

/** The well's own hole sections: hole sizes recorded with its records / operations, numbered by its hole-section table. */
export function wellSections(d: WellData): { holeSize: number; sectionNo: number | null }[] {
  const sizes = new Set<number>();
  for (const s of d.eq.sections) if (s.hole_size_in != null) sizes.add(s.hole_size_in);
  for (const r of d.recs) if (r.hole_size_in != null) sizes.add(r.hole_size_in);
  for (const o of d.eq.operations) if (o.hole_size_in != null) sizes.add(o.hole_size_in);
  const no = (h: number) => d.eq.sections.find(s => s.hole_size_in === h)?.section_no ?? null;
  const first = (h: number) => Math.min(...[...d.recs.filter(r => r.hole_size_in === h).map(r => r.t), ...d.eq.operations.filter(o => o.hole_size_in === h).map(o => ms(o.start_at))].filter(isFinite));
  return [...sizes].map(h => ({ holeSize: h, sectionNo: no(h) })).sort((a, b) => (a.sectionNo ?? 99) - (b.sectionNo ?? 99) || first(a.holeSize) - first(b.holeSize));
}
/** The formation names recorded with the well's drilling records, in drilling order. */
export function wellFormations(d: WellData): string[] {
  const out: string[] = [];
  for (const r of d.recs) if (r.formation_name && !out.includes(r.formation_name)) out.push(r.formation_name);
  return out;
}

// ------------------------------------------------------------------ ROP per section / per formation
export interface RopRow {
  key: string; wellId: string; wellName: string; by: 'section' | 'formation';
  holeSize: number | null; sectionNo: number | null; formation: string | null; sections: number[];
  top: number | null; bottom: number | null; footage: number; hours: number; rop: number | null; min: number | null; max: number | null; n: number;
  /** formation found in more than one depth interval of the well */
  split: boolean; calc: Calc;
}
interface Piece { well: WellData; holeSize: number | null; formation: string | null; t0: number; t1: number; md0: number; md1: number; ft: number; h: number; src: string | null; recs: number }
interface XPiece extends Excluded { holeSize: number | null; formation: string | null }

/** Drilling pieces: consecutive on-bottom records of one report entry with the same hole size and formation. */
function drillPieces(d: WellData, f: Filters, excl: XPiece[]): Piece[] {
  const out: Piece[] = [];
  let cur: Piece | null = null;
  const flush = () => {
    if (!cur) return;
    const c = cur;
    const x = (reason: string) => excl.push({ label: `${Math.round(c.md0)}–${Math.round(c.md1)} ft`, reason, t: c.t0, src: c.src, holeSize: c.holeSize, formation: c.formation });
    if (!(c.ft > 0)) x('drilling entry without new hole recorded (footage 0): not counted in footage or drilling time');
    else if (!(c.h > 0)) x('no on-bottom drilling time (entry duration fully NPT or zero)');
    else out.push(c);
    cur = null;
  };
  for (const r of d.recs) {
    if (!onBottom(r) || !inRange(r.t, f)) { flush(); continue; }
    const h = Math.max(0, r.dt - r.npt);
    if (cur && cur.src === (r.source_ref ?? null) && cur.holeSize === (r.hole_size_in ?? null) && cur.formation === (r.formation_name ?? null) && r.t - cur.t1 < 60000) {
      cur.t1 = r.t + r.dt * 3600000; cur.md1 = r.hole; cur.ft += r.ft; cur.h += h; cur.recs++;
    } else {
      flush();
      cur = { well: d, holeSize: r.hole_size_in ?? null, formation: r.formation_name ?? null, t0: r.t, t1: r.t + r.dt * 3600000, md0: r.hole - r.ft, md1: r.hole, ft: r.ft, h, src: r.source_ref ?? null, recs: 1 };
    }
  }
  flush();
  return out;
}

function ropRow(key: string, d: WellData, by: RopRow['by'], ps: Piece[], excluded: Excluded[], holeSize: number | null, formation: string | null): RopRow {
  const footage = ps.reduce((s, p) => s + p.ft, 0), hours = ps.reduce((s, p) => s + p.h, 0);
  const rates = ps.map(p => p.ft / p.h);
  const secs = [...new Set(ps.map(p => p.holeSize).filter((x): x is number => x != null))];
  // a formation recorded in two separate depth ranges of the well is flagged (its boundaries are not one interval)
  let split = false;
  if (by === 'formation' && formation) {
    const others = d.recs.filter(r => onBottom(r) && r.formation_name && r.formation_name !== formation);
    const lo = Math.min(...ps.map(p => p.md0)), hi = Math.max(...ps.map(p => p.md1));
    split = others.some(r => r.hole - r.ft > lo + 1 && r.hole < hi - 1);
  }
  const sNo = holeSize != null ? d.eq.sections.find(s => s.hole_size_in === holeSize)?.section_no ?? null : null;
  return {
    key, wellId: d.well.id, wellName: d.well.name, by, holeSize, sectionNo: sNo, formation, sections: secs,
    top: ps.length ? Math.min(...ps.map(p => p.md0)) : null, bottom: ps.length ? Math.max(...ps.map(p => p.md1)) : null,
    footage, hours, rop: hours > 0 ? footage / hours : null, min: rates.length ? Math.min(...rates) : null, max: rates.length ? Math.max(...rates) : null, n: ps.length, split,
    calc: {
      formula: 'Average ROP = total drilled footage ÷ total on-bottom drilling time (rotary + slide, NPT excluded). Minimum / maximum = interval-average ROP of the individual report entries (footage ÷ time of each entry); instantaneous ROP is not used.',
      included: ps.map(p => ({ label: p.formation ?? '', t0: p.t0, t1: p.t1, md0: p.md0, md1: p.md1, src: p.src, values: { 'footage (ft)': round(p.ft, 1), 'drilling time (h)': round(p.h, 2), 'ROP (ft/h)': round(p.ft / p.h, 1), records: p.recs } })),
      excluded,
    },
  };
}
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

export function ropPerSection(wells: WellData[], f: Filters): RopRow[] {
  const out: RopRow[] = [];
  for (const d of wells) {
    const excl: XPiece[] = [];
    const ps = drillPieces(d, f, excl).filter(p => (f.formation == null || p.formation === f.formation));
    const sizes = [...new Set(ps.map(p => p.holeSize))];
    for (const h of sizes) {
      if (f.holeSize != null && h !== f.holeSize) continue;
      const ex = excl.filter(e => e.holeSize === h && (f.formation == null || e.formation === f.formation)).map(({ holeSize: _h, formation: _f, ...e }) => e);
      out.push(ropRow(`${d.well.id}:s:${h ?? 'na'}`, d, 'section', ps.filter(p => p.holeSize === h), ex, h, null));
    }
  }
  return out.sort((a, b) => a.wellName.localeCompare(b.wellName) || (a.sectionNo ?? 99) - (b.sectionNo ?? 99) || (a.top ?? 0) - (b.top ?? 0));
}
export function ropPerFormation(wells: WellData[], f: Filters): RopRow[] {
  const out: RopRow[] = [];
  for (const d of wells) {
    const excl: XPiece[] = [];
    const ps = drillPieces(d, f, excl).filter(p => f.holeSize == null || p.holeSize === f.holeSize);
    const names = [...new Set(ps.map(p => p.formation))];
    for (const n of names) {
      if (f.formation != null && n !== f.formation) continue;
      const ex = excl.filter(e => e.formation === n && (f.holeSize == null || e.holeSize === f.holeSize)).map(({ holeSize: _h, formation: _f, ...e }) => e);
      out.push(ropRow(`${d.well.id}:f:${n ?? 'na'}`, d, 'formation', ps.filter(p => p.formation === n), ex, null, n));
    }
  }
  return out.sort((a, b) => a.wellName.localeCompare(b.wellName) || (a.top ?? 0) - (b.top ?? 0));
}

// ------------------------------------------------------------------ tripped distance from the operation text
export interface TripInterval { from: number; to: number; basis: string }
/** "from 601 m to 257 m", "f/ 286 m t/ 500 m", "from surface to 608 m"; null when the entry does not state both depths. */
export function tripInterval(text: string | null | undefined, unit: 'ft' | 'm'): TripInterval | null {
  if (!text) return null;
  const surf = /\bfrom\s+(?:the\s+)?surface\s+(?:to|till|until)\s+([\d,]+(?:\.\d+)?)\s*(m|ft|')?(?![a-z])/i.exec(text);
  const iv = analyzeNarrative(text).intervals.find(i => i.kind === 'trip' || i.kind === 'other');
  const toSurf = /\b(?:from|f\/)\s*([\d,]+(?:\.\d+)?)\s*(m|ft|')?\s+(?:to|t\/|till|until)\s+(?:the\s+)?surface\b/i.exec(text);
  // the first stated interval of the entry is its tripping movement
  const numAt = text.search(/\b(?:from|f\/)\s*[\d,]/i);
  const uOf = (s: string | undefined): 'ft' | 'm' => (s ? (s === 'm' ? 'm' : 'ft') : unit);
  if (surf && (!iv || numAt < 0 || surf.index < numAt)) return { from: 0, to: toFt(Number(surf[1].replace(/,/g, '')), uOf(surf[2]), unit), basis: `"${surf[0]}" (surface = 0)` };
  if (toSurf && toSurf.index <= numAt) return { from: toFt(Number(toSurf[1].replace(/,/g, '')), uOf(toSurf[2]), unit), to: 0, basis: `"${toSurf[0]}" (surface = 0)` };
  if (!iv) return null;
  return { from: toFt(iv.from, iv.unit, unit), to: toFt(iv.to, iv.unit, unit), basis: `"from ${iv.from} to ${iv.to}${iv.unit ? ' ' + iv.unit : ''}"` };
}

// ------------------------------------------------------------------ casing and BHA tripping speed
export interface TripOp {
  op: Operation; well: WellData; type: TripType; holeSize: number | null; sectionNo: number | null;
  casingOd: number | null; bhaRunId: string | null; bhaRunNo: number | null; bhaType: string | null;
  from: number; to: number; distance: number; hours: number; speed: number; basis: string;
}
export interface TripRow {
  key: string; wellId: string; wellName: string; kind: 'casing' | 'bha'; type: TripType; holeSize: number | null; sectionNo: number | null;
  casingOd: number | null; bhaRunId: string | null; bhaRunNo: number | null; bhaType: string | null;
  top: number | null; bottom: number | null; distance: number; hours: number; speed: number | null; min: number | null; max: number | null; n: number; calc: Calc;
}
const CASING = new Set(['CSG_RUN', 'LNR_RUN']), BHA_TRIP = new Set(['TRIP_IN', 'TRIP_OUT']);

/** Valid tripping operations of one kind and the excluded ones (with the reason). */
export function tripOps(d: WellData, kind: 'casing' | 'bha', f: Filters): { ops: TripOp[]; excluded: (Excluded & { op: Operation })[] } {
  const unit = d.well.source_depth_unit === 'ft' ? 'ft' : 'm';
  const ops: TripOp[] = [], excluded: (Excluded & { op: Operation })[] = [];
  const td = d.recs.reduce((m, r) => Math.max(m, r.hole), 0);
  for (const o of d.eq.operations) {
    if (!(kind === 'casing' ? CASING : BHA_TRIP).has(o.type_code)) continue;
    const t = ms(o.start_at);
    if (!inRange(t, f)) continue;
    const x = (reason: string) => excluded.push({ op: o, label: o.description ?? o.type_code, reason, t, src: o.source_ref });
    const iv = tripInterval(o.text, unit);
    if (!iv) { x('the entry does not state both the start and the end depth of the trip'); continue; }
    if (td > 0 && Math.max(iv.from, iv.to) > td * 1.02) { x(`a depth in the text (${Math.round(Math.max(iv.from, iv.to))} ft) is deeper than the well's deepest recorded depth (${Math.round(td)} ft): probably a typing error in the report`); continue; }
    if (!(o.duration_h > 0)) { x('no duration recorded'); continue; }
    if (o.is_npt) { x('entry classified as NPT in the report (its time is not tripping time)'); continue; }
    const down = iv.to > iv.from;
    let type: TripType;
    if (kind === 'bha') {
      if ((o.type_code === 'TRIP_IN') !== down) { x(`the depths in the text (${Math.round(iv.from)} → ${Math.round(iv.to)} ft) contradict the operation type (${o.type_code === 'TRIP_IN' ? 'trip in' : 'trip out'})`); continue; }
      type = down ? 'RIH' : 'POOH';
    } else type = o.type_code === 'LNR_RUN' ? (down ? 'Liner Running' : 'Liner Pulling') : (down ? 'Casing Running' : 'Casing Pulling');
    const run = o.bha_run_id ? d.eq.runs.find(r => r.id === o.bha_run_id) ?? null : null;
    const cs = o.casing_string_id ? d.eq.casings.find(c => c.id === o.casing_string_id) ?? null : null;
    const distance = Math.abs(iv.to - iv.from);
    ops.push({ op: o, well: d, type, holeSize: o.hole_size_in, sectionNo: o.hole_size_in != null ? d.eq.sections.find(s => s.hole_size_in === o.hole_size_in)?.section_no ?? null : null,
      casingOd: cs?.od_in ?? null, bhaRunId: run?.id ?? null, bhaRunNo: run?.run_no ?? null, bhaType: run?.bha_type ?? null,
      from: iv.from, to: iv.to, distance, hours: o.duration_h, speed: distance / o.duration_h, basis: iv.basis });
  }
  return { ops, excluded };
}

export function tripRows(wells: WellData[], kind: 'casing' | 'bha', f: Filters): TripRow[] {
  const out: TripRow[] = [];
  for (const d of wells) {
    const { ops, excluded } = tripOps(d, kind, f);
    const keep = ops.filter(o => (f.holeSize == null || o.holeSize === f.holeSize) && (f.tripType == null || o.type === f.tripType)
      && (f.casingOd == null || o.casingOd === f.casingOd) && (f.bhaRunId == null || o.bhaRunId === f.bhaRunId));
    // one row per actual section + casing size + operation type (casing), or per actual BHA run + trip type (BHA); runs are never merged
    const groups = new Map<string, TripOp[]>();
    for (const o of keep) {
      const k = kind === 'casing' ? `${o.holeSize ?? 'na'}|${o.casingOd ?? 'na'}|${o.type}` : `${o.bhaRunId ?? 'na'}|${o.type}`;
      groups.set(k, [...(groups.get(k) ?? []), o]);
    }
    for (const [k, g] of groups) {
      const a = g[0], distance = g.reduce((s, o) => s + o.distance, 0), hours = g.reduce((s, o) => s + o.hours, 0);
      const sp = g.map(o => o.speed);
      const ex = excluded.filter(e => kind === 'casing' ? (e.op.hole_size_in ?? 'na') === (a.holeSize ?? 'na') : (e.op.bha_run_id ?? 'na') === (a.bhaRunId ?? 'na'));
      out.push({
        key: `${d.well.id}:${kind}:${k}`, wellId: d.well.id, wellName: d.well.name, kind, type: a.type, holeSize: a.holeSize, sectionNo: a.sectionNo,
        casingOd: a.casingOd, bhaRunId: a.bhaRunId, bhaRunNo: a.bhaRunNo, bhaType: a.bhaType,
        top: Math.min(...g.map(o => Math.min(o.from, o.to))), bottom: Math.max(...g.map(o => Math.max(o.from, o.to))),
        distance, hours, speed: hours > 0 ? distance / hours : null, min: g.length > 1 ? Math.min(...sp) : null, max: g.length > 1 ? Math.max(...sp) : null, n: g.length,
        calc: {
          formula: 'Average tripping speed = total tripped distance ÷ total duration of the tripping entries. Distance = |end depth − start depth| as written in each entry ("from … to …"); duration = the entry\'s recorded start-to-end time.',
          included: g.map(o => ({ label: o.op.description ?? o.op.type_code, t0: ms(o.op.start_at), t1: ms(o.op.end_at), md0: o.from, md1: o.to, src: o.op.source_ref, values: { 'distance (ft)': round(o.distance, 1), 'duration (h)': o.hours, 'speed (ft/h)': round(o.speed, 1), 'depths read from': o.basis } })),
          excluded: ex.map(({ op: _o, ...e }) => e),
        },
      });
    }
  }
  return out.sort((a, b) => a.wellName.localeCompare(b.wellName) || (a.sectionNo ?? 99) - (b.sectionNo ?? 99) || (a.bhaRunNo ?? 999) - (b.bhaRunNo ?? 999) || a.type.localeCompare(b.type));
}

// ------------------------------------------------------------------ BOP nipple up / nipple down
export interface BopEvent {
  key: string; wellId: string; wellName: string; type: 'N/U' | 'N/D'; holeSize: number | null; sectionNo: number | null;
  start: number; end: number; hours: number; netHours: number; config: string | null; n: number; calc: Calc;
}
/** Groups of BOP N/U (or N/D) entries: consecutive entries of the same type, less than 12 h apart. */
export function bopEvents(wells: WellData[], f: Filters): BopEvent[] {
  const out: BopEvent[] = [];
  for (const d of wells) {
    for (const [code, type] of [['BOP_INST', 'N/U'], ['BOP_REMOVE', 'N/D']] as const) {
      const ops = d.eq.operations.filter(o => o.type_code === code && inRange(ms(o.start_at), f)).sort((a, b) => ms(a.start_at) - ms(b.start_at));
      const groups: Operation[][] = [];
      for (const o of ops) {
        const g = groups[groups.length - 1], last = g?.[g.length - 1];
        // consecutive entries of one installation belong together even when the report's section label changes between them
        if (last && ms(o.start_at) - ms(last.end_at) <= 12 * 3600000) g.push(o); else groups.push([o]);
      }
      for (const g of groups) {
        if (f.holeSize != null && g[0].hole_size_in !== f.holeSize) continue;
        const start = ms(g[0].start_at), end = ms(g[g.length - 1].end_at);
        if (!isFinite(start) || !isFinite(end) || end < start) continue;
        const between = d.eq.operations.filter(o => !g.includes(o) && ms(o.start_at) >= start && ms(o.end_at) <= end);
        const cfg = g.map(o => /(\d{1,2}(?:-\d\/\d{1,2})?(?:"|''|”)?\s*\d{1,2}\s*K)\s*(?:BOP|B\.O\.P)[^.;-]{0,20}/i.exec(o.text ?? '')?.[0]?.trim()).find(Boolean) ?? null;
        out.push({
          key: `${d.well.id}:${type}:${start}`, wellId: d.well.id, wellName: d.well.name, type, holeSize: g[0].hole_size_in,
          sectionNo: g[0].hole_size_in != null ? d.eq.sections.find(s => s.hole_size_in === g[0].hole_size_in)?.section_no ?? null : null,
          start, end, hours: (end - start) / 3600000, netHours: g.reduce((s, o) => s + o.duration_h, 0), config: cfg, n: g.length,
          calc: {
            formula: `BOP ${type} duration = end time of the last "${type === 'N/U' ? 'Nipple up' : 'Nipple down'} B.O.P" entry − start time of the first one (consecutive entries less than 12 h apart form one event). Net time = sum of those entries.`,
            included: g.map(o => ({ label: o.description ?? o.type_code, t0: ms(o.start_at), t1: ms(o.end_at), md0: null, md1: null, src: o.source_ref, values: { 'duration (h)': o.duration_h, NPT: o.is_npt ? 'yes' : 'no' } })),
            excluded: between.map(o => ({ label: o.description ?? o.type_code, reason: 'other operation inside the event window: counted in the elapsed duration, not in the net time', t: ms(o.start_at), src: o.source_ref })),
          },
        });
      }
    }
  }
  return out.sort((a, b) => a.wellName.localeCompare(b.wellName) || a.start - b.start);
}

// ------------------------------------------------------------------ summary cards (weighted, never an average of averages)
export interface Card { key: 'rop' | 'casing' | 'bha' | 'nu' | 'nd'; value: number | null; unit: 'rop' | 'speed' | 'h'; wells: number; records: number; status: 'Available' | 'Partial' | 'Insufficient Data'; method: string }
export function cards(wells: WellData[], rop: RopRow[], casing: TripRow[], bha: TripRow[], bop: BopEvent[]): Card[] {
  const status = (w: number) => (w === 0 ? 'Insufficient Data' : w < wells.length ? 'Partial' : 'Available') as Card['status'];
  const wt = (rows: { distance?: number; footage?: number; hours: number }[], num: 'distance' | 'footage') => { const h = rows.reduce((s, r) => s + r.hours, 0); return h > 0 ? rows.reduce((s, r) => s + (r[num] ?? 0), 0) / h : null; };
  const w = (ids: string[]) => new Set(ids).size;
  const csg = casing.filter(r => r.type === 'Casing Running' || r.type === 'Casing Pulling'), b = bha.filter(r => r.bhaRunId != null);
  const nu = bop.filter(e => e.type === 'N/U'), nd = bop.filter(e => e.type === 'N/D');
  const mean = (es: BopEvent[]) => (es.length ? es.reduce((s, e) => s + e.hours, 0) / es.length : null);
  return [
    { key: 'rop', value: wt(rop, 'footage'), unit: 'rop', wells: w(rop.filter(r => r.n).map(r => r.wellId)), records: rop.reduce((s, r) => s + r.n, 0), status: status(w(rop.filter(r => r.n).map(r => r.wellId))), method: 'total drilled footage ÷ total on-bottom drilling time of every included drilling entry' },
    { key: 'casing', value: wt(csg, 'distance'), unit: 'speed', wells: w(csg.map(r => r.wellId)), records: csg.reduce((s, r) => s + r.n, 0), status: status(w(csg.map(r => r.wellId))), method: 'total tripped distance ÷ total duration of casing running / pulling entries (liner runs are shown separately)' },
    { key: 'bha', value: wt(b, 'distance'), unit: 'speed', wells: w(b.map(r => r.wellId)), records: b.reduce((s, r) => s + r.n, 0), status: status(w(b.map(r => r.wellId))), method: 'total tripped distance ÷ total duration of RIH / POOH entries linked to an identified BHA run' },
    { key: 'nu', value: mean(nu), unit: 'h', wells: w(nu.map(e => e.wellId)), records: nu.reduce((s, e) => s + e.n, 0), status: status(w(nu.map(e => e.wellId))), method: 'mean elapsed duration of the BOP nipple-up events (each event counts once)' },
    { key: 'nd', value: mean(nd), unit: 'h', wells: w(nd.map(e => e.wellId)), records: nd.reduce((s, e) => s + e.n, 0), status: status(w(nd.map(e => e.wellId))), method: 'mean elapsed duration of the BOP nipple-down events (each event counts once)' },
  ];
}
