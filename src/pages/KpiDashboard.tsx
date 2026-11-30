// KPI Dashboard: ROP per section / formation, casing and BHA tripping speed, BOP nipple up / down time - calculated from each
// well's own stored data (src/lib/kpiDashboard.ts). Sections, formations, BHA runs and casing sizes in the filters are the
// ones present in the data; a KPI that the data cannot support is shown as "Insufficient Data", never estimated.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import * as repo from '../db/repo';
import { usePrefs } from '../lib/context';
import { loadCore } from '../lib/data';
import { bopEvents, cards, NA_BHA, NA_FORMATION, NA_SECTION, NO_FILTERS, ropPerFormation, ropPerSection, tripOps, tripRows, wellFormations, wellSections,
  type BopEvent, type Calc, type Card as KCard, type Filters, type RopRow, type TripRow, type TripType, type WellData } from '../lib/kpiDashboard';
import { dayRange, fmtDateTime } from '../lib/time';
import type { ReportDoc, ReportTable } from '../lib/reports';
import { fmt } from '../lib/units';
import { axis, chartBase, EChart, PALETTE } from '../components/EChart';
import { ExportButtons } from '../components/ReportView';
import { inch } from '../components/SimPanels';
import { Badge, Button, Card, cx, DataTable, Empty, Field, Input, Modal, Notice, PageHeader, Select, Spinner, useAsync } from '../components/ui';

type Cat = 'all' | 'rop' | 'casing' | 'bha' | 'bop';
interface Detail { title: string; sub: string; value: string; calc: Calc }

export default function KpiDashboard() {
  const { t, U } = usePrefs();
  const data = useAsync(async () => {
    const [core, formations] = await Promise.all([loadCore(), repo.listFormations()]);
    const ws = core.summaries.filter(s => s.finalDepth != null).map(s => s.well);
    const wells: WellData[] = await Promise.all(ws.map(async well => {
      const [recs, eq] = await Promise.all([repo.getRecords(well.id), repo.getEquipment(well.id)]);
      return { well, recs, eq };
    }));
    return { wells, canon: repo.canonResolver(formations) };
  }, []);
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [cat, setCat] = useState<Cat>('all');
  const [day, setDay] = useState({ from: '', to: '' });
  const [detail, setDetail] = useState<Detail | null>(null);
  const sectionsRef = useRef<Record<Exclude<Cat, 'all'>, HTMLDivElement | null>>({ rop: null, casing: null, bha: null, bop: null });

  const all = data.data?.wells ?? [];
  const sel = useMemo(() => (f.wellId ? all.filter(w => w.well.id === f.wellId) : all), [all, f.wellId]);
  const F: Filters = { ...f, from: day.from ? dayRange(day.from)[0] : null, to: day.to ? dayRange(day.to)[1] : null };

  // ---- filter options: only values present in the selected wells' data
  const opts = useMemo(() => {
    const sizes = new Map<number, number | null>();
    for (const w of sel) for (const s of wellSections(w)) if (!sizes.has(s.holeSize)) sizes.set(s.holeSize, sel.length === 1 ? s.sectionNo : null);
    const forms = [...new Set(sel.flatMap(wellFormations))];
    const csg = [...new Set(sel.flatMap(w => tripOps(w, 'casing', NO_FILTERS).ops.map(o => o.casingOd)).filter((x): x is number => x != null))].sort((a, b) => b - a);
    const runs = sel.length === 1 ? sel[0].eq.runs : [];
    const types = [...new Set([...sel.flatMap(w => tripOps(w, 'bha', NO_FILTERS).ops.map(o => o.type)), ...sel.flatMap(w => tripOps(w, 'casing', NO_FILTERS).ops.map(o => o.type))])] as TripType[];
    return { sizes: [...sizes].sort((a, b) => (a[1] ?? 99) - (b[1] ?? 99) || b[0] - a[0]), forms, csg, runs, types };
  }, [sel]);

  const rows = useMemo(() => {
    const rs = ropPerSection(sel, F), rf = ropPerFormation(sel, F);
    const cs = tripRows(sel, 'casing', F), bh = tripRows(sel, 'bha', F), bp = bopEvents(sel, F);
    return { rs, rf, cs, bh, bp, cards: cards(sel, rs, cs, bh, bp) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, f, day]);

  if (data.loading && !data.data) return <Spinner label={t('Loading drilling records…')} />;
  if (data.error) return <Notice kind="error">{data.error}</Notice>;
  if (!all.length) return <Empty title={t('No drilling data')} text={t('Add a well with drilling data first. The KPI Dashboard only uses actual well data.')} />;

  const setWell = (id: string) => setF({ ...NO_FILTERS, wellId: id || null, tripType: f.tripType });
  const reset = () => { setF(NO_FILTERS); setDay({ from: '', to: '' }); setCat('all'); };
  const show = (c: Exclude<Cat, 'all'>) => cat === 'all' || cat === c;
  const open = (c: Exclude<Cat, 'all'>) => { setCat(c); setTimeout(() => sectionsRef.current[c]?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  const secName = (h: number | null, no: number | null) => (h == null ? t(NA_SECTION) : `${inch(h)}${no != null ? ` · ${t('Section')} ${no}` : ''}`);
  const dd = (v: number | null) => (v == null ? '—' : U.fd(v));
  const sp = (v: number | null) => (v == null ? t('Insufficient Data') : U.fr(v));
  const hh = (v: number | null) => (v == null ? t('Insufficient Data') : fmt(v, 2));
  const rl = U.rl;

  // ---------------------------------------------------------------- cards
  const CARD: Record<KCard['key'], { name: string; cat: Exclude<Cat, 'all'>; unit: string }> = {
    rop: { name: 'Average ROP', cat: 'rop', unit: rl }, casing: { name: 'Average Casing Tripping Speed', cat: 'casing', unit: rl },
    bha: { name: 'Average BHA Tripping Speed', cat: 'bha', unit: rl }, nu: { name: 'Average BOP N/U Time', cat: 'bop', unit: 'h' }, nd: { name: 'Average BOP N/D Time', cat: 'bop', unit: 'h' },
  };
  const cardVal = (c: KCard) => (c.value == null ? null : c.unit === 'h' ? fmt(c.value, 2) : U.fr(c.value));

  // ---------------------------------------------------------------- export (respects the filters)
  const filterText = () => [
    [t('Well'), f.wellId ? sel[0]?.well.name ?? '' : t('All wells')], [t('Hole section'), f.holeSize != null ? `${inch(f.holeSize)}` : t('All')],
    [t('Formation'), f.formation ?? t('All')], [t('Date range'), day.from || day.to ? `${day.from || 'start'} to ${day.to || 'end'} (${t('Baghdad')})` : t('All')],
    [t('Casing size'), f.casingOd != null ? `${inch(f.casingOd)}` : t('All')], [t('BHA run'), f.bhaRunId ? `${t('Run')} ${opts.runs.find(r => r.id === f.bhaRunId)?.run_no ?? ''}` : t('All')],
    [t('Trip type'), f.tripType ? t(f.tripType) : t('All')], [t('Depth unit'), U.dl],
  ] as [string, string][];
  const r1 = (v: number | null, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  const doc = (): ReportDoc => {
    const tables: ReportTable[] = [
      { heading: 'KPI summary', columns: ['KPI', 'Value', 'Unit', 'Wells', 'Valid records', 'Status', 'Calculation method'], rows: rows.cards.map(c => [CARD[c.key].name, cardVal(c) ?? 'Insufficient Data', CARD[c.key].unit, c.wells, c.records, c.status, c.method]) },
      { heading: 'ROP per section', columns: ['Well', 'Section', `Hole size (in)`, `Start depth (${U.dl})`, `End depth (${U.dl})`, `Footage (${U.dl})`, 'Drilling time (h)', `Average ROP (${rl})`, `Min ROP (${rl})`, `Max ROP (${rl})`, 'Valid entries'],
        rows: rows.rs.map(r => [r.wellName, r.holeSize == null ? NA_SECTION : r.sectionNo != null ? `Section ${r.sectionNo}` : '', r.holeSize, r1(U.d(r.top), 0), r1(U.d(r.bottom), 0), r1(U.d(r.footage), 0), r1(r.hours, 2), r1(U.r(r.rop)), r1(U.r(r.min)), r1(U.r(r.max)), r.n]) },
      { heading: 'ROP per formation', columns: ['Well', 'Formation', 'Hole size (in)', `Start depth (${U.dl})`, `End depth (${U.dl})`, `Footage (${U.dl})`, 'Drilling time (h)', `Average ROP (${rl})`, 'Valid entries'],
        rows: rows.rf.map(r => [r.wellName, r.formation ?? NA_FORMATION, r.sections.join(' / ') || NA_SECTION, r1(U.d(r.top), 0), r1(U.d(r.bottom), 0), r1(U.d(r.footage), 0), r1(r.hours, 2), r1(U.r(r.rop)), r.n]) },
      { heading: 'Casing tripping', columns: ['Well', 'Hole size (in)', 'Casing size (in)', 'Operation', `Start depth (${U.dl})`, `End depth (${U.dl})`, `Distance (${U.dl})`, 'Duration (h)', `Average speed (${rl})`, 'Valid operations'],
        rows: rows.cs.map(r => [r.wellName, r.holeSize ?? NA_SECTION, r.casingOd ?? 'Not available', r.type, r1(U.d(r.top), 0), r1(U.d(r.bottom), 0), r1(U.d(r.distance), 0), r1(r.hours, 2), r1(U.r(r.speed)), r.n]) },
      { heading: 'BHA tripping', columns: ['Well', 'Hole size (in)', 'BHA run', 'BHA configuration', 'Trip', `Start depth (${U.dl})`, `End depth (${U.dl})`, 'Duration (h)', `Average speed (${rl})`, 'Valid trips'],
        rows: rows.bh.map(r => [r.wellName, r.holeSize ?? NA_SECTION, r.bhaRunNo ?? NA_BHA, r.bhaType ?? 'Not available', r.type, r1(U.d(r.top), 0), r1(U.d(r.bottom), 0), r1(r.hours, 2), r1(U.r(r.speed)), r.n]) },
      { heading: 'BOP N/U and N/D', columns: ['Well', 'Operation', 'Start (Baghdad)', 'End (Baghdad)', 'Duration (h)', 'Net entry time (h)', 'BOP configuration', 'Entries'],
        rows: rows.bp.map(e => [e.wellName, e.type, fmtDateTime(e.start), fmtDateTime(e.end), r1(e.hours, 2), r1(e.netHours, 2), e.config ?? 'Not available', e.n]) },
      { heading: 'Well-to-well comparison', columns: ['Well', `ROP (${rl})`, `Casing speed (${rl})`, `BHA trip speed (${rl})`, 'BOP N/U avg (h)', 'BOP N/D avg (h)'],
        rows: sel.map(w => { const c = cards([w], rows.rs.filter(r => r.wellId === w.well.id), rows.cs.filter(r => r.wellId === w.well.id), rows.bh.filter(r => r.wellId === w.well.id), rows.bp.filter(e => e.wellId === w.well.id)); return [w.well.name, ...c.map(x => (x.value == null ? 'Insufficient Data' : r1(x.unit === 'h' ? x.value : U.r(x.value), 2)))]; }) },
    ];
    return { title: 'KPI Dashboard', subtitle: f.wellId ? sel[0]?.well.name : 'All wells',
      meta: [...filterText(), ['Source', `${sel.length} well(s) · calculated from the stored drilling records and operations`]], tables,
      notes: [
        'ROP = total drilled footage ÷ total on-bottom drilling time (rotary + slide, NPT excluded); minimum / maximum = interval-average ROP of individual report entries.',
        'Tripping speed = total tripped distance ÷ total duration of the tripping entries; distances are the "from ... to ..." depths written in each entry.',
        'BOP N/U or N/D duration = end of the last entry - start of the first entry of one event (the operations the report classifies as Nipple up / Nipple down B.O.P).',
        'All aggregates are weighted by footage, distance or time - never an average of averages. Sections and formations are the ones recorded in each well; nothing is assumed.',
        `Depths in ${U.dl} (MD); speeds in ${rl}; times in Baghdad local time.`,
      ] };
  };

  // ---------------------------------------------------------------- charts (click a bar = its underlying records)
  const bar = (cats: string[], series: { name: string; data: (number | null)[]; color?: string }[], unit: string, onPick: (si: number, ci: number) => void, horizontal = false) =>
    <Bars cats={cats} series={series} unit={unit} onPick={onPick} horizontal={horizontal} t={t} />;
  const wellsIn = (ids: string[]) => sel.filter(w => ids.includes(w.well.id));
  const color = (id: string) => PALETTE[Math.max(0, all.findIndex(w => w.well.id === id)) % PALETTE.length];

  // ROP per section: categories = exact recorded hole sizes; a well appears only for the sizes it actually drilled
  const secCats = [...new Set(rows.rs.map(r => r.holeSize))].sort((a, b) => (b ?? -1) - (a ?? -1));
  const ropSecWells = wellsIn([...new Set(rows.rs.map(r => r.wellId))]);
  // ROP per formation: compared across wells only on the same (mapped) formation identity
  const fKey = (n: string | null) => (n == null ? '__na' : data.data!.canon(n) ?? n.trim().toLowerCase());
  const fCats: { key: string; label: string }[] = [];
  for (const r of rows.rf) if (!fCats.some(c => c.key === fKey(r.formation))) fCats.push({ key: fKey(r.formation), label: r.formation ?? t(NA_FORMATION) });
  const ropFmWells = wellsIn([...new Set(rows.rf.map(r => r.wellId))]);

  const openRop = (r: RopRow) => setDetail({ title: r.by === 'section' ? t('ROP per section') : t('ROP per formation'), value: `${U.fr(r.rop)} ${rl}`,
    sub: `${r.wellName} · ${r.by === 'section' ? secName(r.holeSize, r.sectionNo) : `${r.formation ?? t(NA_FORMATION)}${r.sections.length ? ` · ${r.sections.map(s => inch(s)).join(' / ')}` : ''}`} · ${dd(r.top)}–${dd(r.bottom)} ${U.dl} · ${U.fd(r.footage)} ${U.dl} / ${fmt(r.hours, 2)} h`, calc: r.calc });
  const openTrip = (r: TripRow) => setDetail({ title: r.kind === 'casing' ? t('Casing tripping speed') : t('BHA tripping speed'), value: `${sp(r.speed)} ${rl}`,
    sub: `${r.wellName} · ${secName(r.holeSize, r.sectionNo)} · ${r.kind === 'casing' ? `${r.casingOd != null ? inch(r.casingOd) : t('Casing size not available')}` : r.bhaRunNo != null ? `${t('BHA run')} ${r.bhaRunNo}${r.bhaType ? ` (${r.bhaType})` : ''}` : t(NA_BHA)} · ${t(r.type)} · ${U.fd(r.distance)} ${U.dl} / ${fmt(r.hours, 2)} h`, calc: r.calc });
  const openBop = (e: BopEvent) => setDetail({ title: `BOP ${e.type}`, value: `${fmt(e.hours, 2)} h`, sub: `${e.wellName} · ${fmtDateTime(e.start)} → ${fmtDateTime(e.end)} (${t('Baghdad')}) · ${e.config ?? t('BOP configuration not stated')} · ${t('net entry time')} ${fmt(e.netHours, 2)} h`, calc: e.calc });

  const one = sel.length === 1 ? sel[0] : null;
  return (
    <div className="space-y-4">
      <PageHeader title={t('KPI Dashboard')} subtitle={t('Operational KPIs calculated from the actual records of each well. Sections, formations, BHA runs and casing sizes are the ones present in the data.')}
        actions={<ExportButtons doc={doc} />} />

      {/* ---------------------------------------------------------- filters */}
      <Card>
        <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <Field label={t('Well')}><Select value={f.wellId ?? ''} onChange={e => setWell(e.target.value)}><option value="">{t('All wells')} ({all.length})</option>{all.map(w => <option key={w.well.id} value={w.well.id}>{w.well.name}</option>)}</Select></Field>
          <Field label={t('Hole section')}><Select value={f.holeSize ?? ''} onChange={e => setF({ ...f, holeSize: e.target.value === '' ? null : Number(e.target.value) })} disabled={!opts.sizes.length}>
            <option value="">{opts.sizes.length ? t('All') : t('Data Not Available')}</option>{opts.sizes.map(([h, no]) => <option key={h} value={h}>{secName(h, no)}</option>)}</Select></Field>
          <Field label={t('Formation')}><Select value={f.formation ?? ''} onChange={e => setF({ ...f, formation: e.target.value || null })} disabled={!opts.forms.length}>
            <option value="">{opts.forms.length ? t('All') : t('Data Not Available')}</option>{opts.forms.map(n => <option key={n} value={n}>{n}</option>)}</Select></Field>
          <Field label={`${t('From')} (${t('Baghdad')})`}><Input type="date" value={day.from} onChange={e => setDay(d => ({ ...d, from: e.target.value }))} /></Field>
          <Field label={`${t('To')} (${t('Baghdad')})`}><Input type="date" value={day.to} onChange={e => setDay(d => ({ ...d, to: e.target.value }))} /></Field>
          <Field label={t('KPI category')}><Select value={cat} onChange={e => setCat(e.target.value as Cat)}>
            {(['all', 'rop', 'casing', 'bha', 'bop'] as Cat[]).map(c => <option key={c} value={c}>{t({ all: 'All KPIs', rop: 'ROP', casing: 'Casing tripping', bha: 'BHA tripping', bop: 'BOP N/U and N/D' }[c])}</option>)}</Select></Field>
          <Field label={t('Casing size')}><Select value={f.casingOd ?? ''} onChange={e => setF({ ...f, casingOd: e.target.value === '' ? null : Number(e.target.value) })} disabled={!opts.csg.length}>
            <option value="">{opts.csg.length ? t('All') : t('Data Not Available')}</option>{opts.csg.map(c => <option key={c} value={c}>{inch(c)}</option>)}</Select></Field>
          <Field label={t('BHA run')} hint={!one ? t('select one well') : undefined}><Select value={f.bhaRunId ?? ''} onChange={e => setF({ ...f, bhaRunId: e.target.value || null })} disabled={!opts.runs.length}>
            <option value="">{opts.runs.length ? t('All') : one ? t('Data Not Available') : t('All')}</option>{opts.runs.map(r => <option key={r.id} value={r.id}>{t('Run')} {r.run_no}{r.bha_type ? ` · ${r.bha_type}` : ''}{r.hole_size_in != null ? ` · ${inch(r.hole_size_in)}` : ''}</option>)}</Select></Field>
          <Field label={t('Trip type')}><Select value={f.tripType ?? ''} onChange={e => setF({ ...f, tripType: (e.target.value || null) as TripType | null })} disabled={!opts.types.length}>
            <option value="">{opts.types.length ? t('All') : t('Data Not Available')}</option>{opts.types.map(x => <option key={x} value={x}>{t(x)}</option>)}</Select></Field>
          <div className="flex items-end"><Button onClick={reset}>{t('Reset filters')}</Button></div>
        </div>
      </Card>

      {/* ---------------------------------------------------------- the selected well's own data */}
      {one && (
        <Card title={`${one.well.name} · ${t('data available for the KPIs')}`}>
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <Avail label={t('Hole sections')} t={t}>{wellSections(one).length ? wellSections(one).map(s => {
              const hs = one.eq.sections.find(x => x.hole_size_in === s.holeSize);
              return <div key={s.holeSize}>{secName(s.holeSize, s.sectionNo)}{hs?.top_md_ft != null && hs.bottom_md_ft != null && <span className="text-mute"> · {dd(hs.top_md_ft)}–{dd(hs.bottom_md_ft)} {U.dl}</span>}</div>;
            }) : null}</Avail>
            <Avail label={t('Formations')} t={t}>{wellFormations(one).length ? <span className="leading-5">{wellFormations(one).join(' · ')}</span> : null}</Avail>
            <Avail label={t('Operations')} t={t}>
              <div>{t('Drilling records')}: <b className="num">{one.recs.length.toLocaleString('en-US')}</b></div>
              <div>{t('BHA runs')}: <b className="num">{one.eq.runs.length || t('Data Not Available')}</b></div>
              <div>{t('Casing / liner operations')}: <b className="num">{one.eq.operations.filter(o => o.type_code === 'CSG_RUN' || o.type_code === 'LNR_RUN').length}</b></div>
              <div>{t('Trip operations')}: <b className="num">{one.eq.operations.filter(o => o.type_code === 'TRIP_IN' || o.type_code === 'TRIP_OUT').length}</b></div>
              <div>{t('BOP N/U / N/D entries')}: <b className="num">{one.eq.operations.filter(o => o.type_code === 'BOP_INST').length} / {one.eq.operations.filter(o => o.type_code === 'BOP_REMOVE').length}</b></div>
            </Avail>
          </div>
        </Card>
      )}

      {/* ---------------------------------------------------------- KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {rows.cards.map(c => (
          <button key={c.key} onClick={() => open(CARD[c.key].cat)} className="rounded-lg border border-line bg-panel/90 p-3 text-start hover:border-cyan-500/60 focus-visible:outline focus-visible:outline-cyan-500/60">
            <div className="text-[11px] font-medium uppercase tracking-wide text-mute">{t(CARD[c.key].name)}</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              {cardVal(c) == null ? <span className="text-sm font-semibold text-yellow-200">{t('Insufficient Data')}</span>
                : <><span className="num text-2xl font-semibold text-ink">{cardVal(c)}</span><span className="text-xs text-mute">{CARD[c.key].unit}</span></>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-mute">
              <span className="num">{c.wells} {t('well(s)')} · {c.records.toLocaleString('en-US')} {t('valid records')}</span>
              <Badge color={c.status === 'Available' ? 'green' : c.status === 'Partial' ? 'yellow' : 'red'}>{t(c.status)}</Badge>
            </div>
            <p className="mt-1 line-clamp-2 text-[10px] text-mute" title={c.method}>{t(c.method)}</p>
          </button>
        ))}
      </div>

      {/* ---------------------------------------------------------- ROP */}
      {show('rop') && (
        <div ref={el => { sectionsRef.current.rop = el; }} className="scroll-mt-4 space-y-3">
          <h2 className="text-base font-semibold">{t('ROP analysis')}</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            <Card title={`${t('ROP per section')} (${rl})`} right={t('same recorded hole size only')}>
              {rows.rs.length ? bar(secCats.map(h => (h == null ? t(NA_SECTION) : `${inch(h)}`)), ropSecWells.map(w => ({ name: w.well.name, color: color(w.well.id), data: secCats.map(h => { const r = rows.rs.find(x => x.wellId === w.well.id && x.holeSize === h); return r?.rop == null ? null : Math.round(U.r(r.rop)! * 10) / 10; }) })), rl,
                (si, ci) => { const r = rows.rs.find(x => x.wellId === ropSecWells[si].well.id && x.holeSize === secCats[ci]); if (r) openRop(r); }) : <NoData t={t} />}
            </Card>
            <Card title={`${t('ROP per formation')} (${rl})`} right={t('compared only on the same formation name or your formation mapping')}>
              {rows.rf.length ? bar(fCats.map(c => c.label), ropFmWells.map(w => ({ name: w.well.name, color: color(w.well.id), data: fCats.map(c => { const r = rows.rf.find(x => x.wellId === w.well.id && fKey(x.formation) === c.key); return r?.rop == null ? null : Math.round(U.r(r.rop)! * 10) / 10; }) })), rl,
                (si, ci) => { const r = rows.rf.find(x => x.wellId === ropFmWells[si].well.id && fKey(x.formation) === fCats[ci].key); if (r) openRop(r); }, true) : <NoData t={t} />}
            </Card>
          </div>
          <Table title={t('ROP per section')} t={t} rows={rows.rs} onRow={openRop} text={r => `${r.wellName} ${r.holeSize ?? ''} ${r.sectionNo ?? ''}`} columns={[
            { key: 'w', label: t('Well'), value: r => r.wellName },
            { key: 's', label: t('Section'), value: r => r.sectionNo ?? 99, render: r => secName(r.holeSize, r.sectionNo) },
            { key: 'h', label: `${t('Hole size')} (in)`, align: 'end', value: r => r.holeSize, render: r => (r.holeSize == null ? t('Data Not Available') : inch(r.holeSize)) },
            { key: 'a', label: `${t('Start depth')} (${U.dl})`, align: 'end', value: r => r.top, render: r => dd(r.top) },
            { key: 'b', label: `${t('End depth')} (${U.dl})`, align: 'end', value: r => r.bottom, render: r => dd(r.bottom) },
            { key: 'ft', label: `${t('Drilled footage')} (${U.dl})`, align: 'end', value: r => r.footage, render: r => U.fd(r.footage) },
            { key: 'dh', label: `${t('Drilling time')} (h)`, align: 'end', value: r => r.hours, render: r => fmt(r.hours, 2) },
            { key: 'r', label: `${t('Average ROP')} (${rl})`, align: 'end', value: r => r.rop, render: r => <b>{sp(r.rop)}</b> },
            { key: 'mn', label: `${t('Min')} (${rl})`, align: 'end', value: r => r.min, render: r => sp(r.min) },
            { key: 'mx', label: `${t('Max')} (${rl})`, align: 'end', value: r => r.max, render: r => sp(r.max) },
            { key: 'n', label: t('Valid entries'), align: 'end', value: r => r.n, render: r => <>{r.n}{r.calc.excluded.length > 0 && <span className="text-mute"> (+{r.calc.excluded.length} {t('excluded')})</span>}</> },
          ]} />
          <Table title={t('ROP per formation')} t={t} rows={rows.rf} onRow={openRop} text={r => `${r.wellName} ${r.formation ?? ''}`} columns={[
            { key: 'w', label: t('Well'), value: r => r.wellName },
            { key: 'f', label: t('Formation'), value: r => r.formation, render: r => <>{r.formation ?? <span className="text-mute">{t(NA_FORMATION)}</span>}{r.split && <Badge color="yellow" className="ms-1">{t('recorded in separate depth intervals')}</Badge>}</> },
            { key: 's', label: t('Section'), render: r => (r.sections.length ? r.sections.map(s => inch(s)).join(' / ') : t(NA_SECTION)) },
            { key: 'a', label: `${t('Start depth')} (${U.dl})`, align: 'end', value: r => r.top, render: r => dd(r.top) },
            { key: 'b', label: `${t('End depth')} (${U.dl})`, align: 'end', value: r => r.bottom, render: r => dd(r.bottom) },
            { key: 'ft', label: `${t('Drilled footage')} (${U.dl})`, align: 'end', value: r => r.footage, render: r => U.fd(r.footage) },
            { key: 'dh', label: `${t('Drilling time')} (h)`, align: 'end', value: r => r.hours, render: r => fmt(r.hours, 2) },
            { key: 'r', label: `${t('Average ROP')} (${rl})`, align: 'end', value: r => r.rop, render: r => <b>{sp(r.rop)}</b> },
            { key: 'n', label: t('Valid entries'), align: 'end', value: r => r.n },
          ]} />
        </div>
      )}

      {/* ---------------------------------------------------------- casing tripping */}
      {show('casing') && (() => {
        const types = [...new Set(rows.cs.map(r => r.type))];
        const wl = wellsIn([...new Set(rows.cs.map(r => r.wellId))]);
        const perWell = (id: string, ty: TripType) => { const g = rows.cs.filter(r => r.wellId === id && r.type === ty), h = g.reduce((s, r) => s + r.hours, 0); return h > 0 ? Math.round(U.r(g.reduce((s, r) => s + r.distance, 0) / h)! * 10) / 10 : null; };
        const keys = rows.cs.map(r => `${r.holeSize ?? 'na'}|${r.type}`).filter((k, i, a) => a.indexOf(k) === i);
        return (
          <div ref={el => { sectionsRef.current.casing = el; }} className="scroll-mt-4 space-y-3">
            <h2 className="text-base font-semibold">{t('Casing tripping analysis')}</h2>
            {rows.cs.length ? <div className="grid gap-3 xl:grid-cols-2">
              <Card title={`${t('Casing / liner speed by section')} (${rl})`}>
                {bar(keys.map(k => { const [h, ty] = k.split('|'); return `${h === 'na' ? t(NA_SECTION) : inch(Number(h))} · ${t(ty)}`; }), wl.map(w => ({ name: w.well.name, color: color(w.well.id), data: keys.map(k => { const r = rows.cs.find(x => x.wellId === w.well.id && `${x.holeSize ?? 'na'}|${x.type}` === k); return r?.speed == null ? null : Math.round(U.r(r.speed)! * 10) / 10; }) })), rl,
                  (si, ci) => { const r = rows.cs.find(x => x.wellId === wl[si].well.id && `${x.holeSize ?? 'na'}|${x.type}` === keys[ci]); if (r) openTrip(r); }, true)}
              </Card>
              <Card title={`${t('Running / pulling speed by well')} (${rl})`} right={t('weighted by distance')}>
                {bar(wl.map(w => w.well.name), types.map((ty, i) => ({ name: t(ty), color: PALETTE[i], data: wl.map(w => perWell(w.well.id, ty)) })), rl,
                  (si, ci) => { const g = rows.cs.filter(r => r.wellId === wl[ci].well.id && r.type === types[si]); if (g[0]) openTrip(g.length === 1 ? g[0] : merged(g)); })}
              </Card>
            </div> : <Card><NoData t={t} /></Card>}
            {!rows.cs.some(r => r.type === 'Casing Pulling') && rows.cs.length > 0 && <p className="text-xs text-mute">{t('Casing pulling: no casing pulling entry with stated start and end depths in the selected data.')}</p>}
            <Table title={t('Casing tripping')} t={t} rows={rows.cs} onRow={openTrip} text={r => `${r.wellName} ${r.type} ${r.casingOd ?? ''} ${r.holeSize ?? ''}`} columns={[
              { key: 'w', label: t('Well'), value: r => r.wellName },
              { key: 's', label: t('Section'), value: r => r.sectionNo ?? 99, render: r => secName(r.holeSize, r.sectionNo) },
              { key: 'c', label: `${t('Casing size')} (in)`, align: 'end', value: r => r.casingOd, render: r => (r.casingOd == null ? t('Not available') : inch(r.casingOd)) },
              { key: 'ty', label: t('Operation'), value: r => r.type, render: r => t(r.type) },
              { key: 'a', label: `${t('Start depth')} (${U.dl})`, align: 'end', value: r => r.top, render: r => dd(r.top) },
              { key: 'b', label: `${t('End depth')} (${U.dl})`, align: 'end', value: r => r.bottom, render: r => dd(r.bottom) },
              { key: 'd', label: `${t('Total distance')} (${U.dl})`, align: 'end', value: r => r.distance, render: r => U.fd(r.distance) },
              { key: 'h', label: `${t('Duration')} (h)`, align: 'end', value: r => r.hours, render: r => fmt(r.hours, 2) },
              { key: 'v', label: `${t('Average speed')} (${rl})`, align: 'end', value: r => r.speed, render: r => <b>{sp(r.speed)}</b> },
              { key: 'mm', label: `${t('Min – max')} (${rl})`, align: 'end', render: r => (r.min == null ? '—' : `${U.fr(r.min)} – ${U.fr(r.max)}`) },
              { key: 'n', label: t('Valid operations'), align: 'end', value: r => r.n, render: r => <>{r.n}{r.calc.excluded.length > 0 && <span className="text-mute"> (+{r.calc.excluded.length} {t('excluded')})</span>}</> },
            ]} />
          </div>
        );
      })()}

      {/* ---------------------------------------------------------- BHA tripping */}
      {show('bha') && (() => {
        const wl = wellsIn([...new Set(rows.bh.map(r => r.wellId))]);
        const runs = rows.bh.map(r => `${r.wellId}|${r.bhaRunId ?? 'na'}`).filter((k, i, a) => a.indexOf(k) === i);
        const runLabel = (k: string) => { const r = rows.bh.find(x => `${x.wellId}|${x.bhaRunId ?? 'na'}` === k)!; return `${sel.length > 1 ? `${r.wellName} · ` : ''}${r.bhaRunNo != null ? `${t('Run')} ${r.bhaRunNo}` : t(NA_BHA)}`; };
        const perWell = (id: string, ty: TripType) => { const g = rows.bh.filter(r => r.wellId === id && r.type === ty && r.bhaRunId != null), h = g.reduce((s, r) => s + r.hours, 0); return h > 0 ? Math.round(U.r(g.reduce((s, r) => s + r.distance, 0) / h)! * 10) / 10 : null; };
        return (
          <div ref={el => { sectionsRef.current.bha = el; }} className="scroll-mt-4 space-y-3">
            <h2 className="text-base font-semibold">{t('BHA tripping analysis')}</h2>
            {rows.bh.length ? <div className="grid gap-3 xl:grid-cols-2">
              <Card title={`${t('RIH / POOH speed by BHA run')} (${rl})`} right={t('runs are never merged')}>
                {bar(runs.map(runLabel), (['RIH', 'POOH'] as TripType[]).map((ty, i) => ({ name: ty, color: PALETTE[i], data: runs.map(k => { const r = rows.bh.find(x => `${x.wellId}|${x.bhaRunId ?? 'na'}` === k && x.type === ty); return r?.speed == null ? null : Math.round(U.r(r.speed)! * 10) / 10; }) })), rl,
                  (si, ci) => { const r = rows.bh.find(x => `${x.wellId}|${x.bhaRunId ?? 'na'}` === runs[ci] && x.type === (si === 0 ? 'RIH' : 'POOH')); if (r) openTrip(r); }, true)}
              </Card>
              <Card title={`${t('RIH / POOH speed by well')} (${rl})`} right={t('identified BHA runs, weighted by distance')}>
                {bar(wl.map(w => w.well.name), (['RIH', 'POOH'] as TripType[]).map((ty, i) => ({ name: ty, color: PALETTE[i], data: wl.map(w => perWell(w.well.id, ty)) })), rl,
                  (si, ci) => { const g = rows.bh.filter(r => r.wellId === wl[ci].well.id && r.type === (si === 0 ? 'RIH' : 'POOH') && r.bhaRunId != null); if (g[0]) openTrip(g.length === 1 ? g[0] : merged(g)); })}
              </Card>
            </div> : <Card><NoData t={t} /></Card>}
            <Table title={t('BHA tripping')} t={t} rows={rows.bh} onRow={openTrip} text={r => `${r.wellName} ${r.bhaRunNo ?? ''} ${r.bhaType ?? ''} ${r.type}`} columns={[
              { key: 'w', label: t('Well'), value: r => r.wellName },
              { key: 's', label: t('Section'), value: r => r.sectionNo ?? 99, render: r => secName(r.holeSize, r.sectionNo) },
              { key: 'r', label: t('BHA run'), value: r => r.bhaRunNo ?? 999, render: r => (r.bhaRunNo == null ? <span className="text-mute">{t(NA_BHA)}</span> : r.bhaRunNo) },
              { key: 'c', label: t('BHA configuration'), value: r => r.bhaType, render: r => r.bhaType ?? <span className="text-mute">{t('Not available')}</span> },
              { key: 'ty', label: t('Trip'), value: r => r.type },
              { key: 'a', label: `${t('Start depth')} (${U.dl})`, align: 'end', value: r => r.top, render: r => dd(r.top) },
              { key: 'b', label: `${t('End depth')} (${U.dl})`, align: 'end', value: r => r.bottom, render: r => dd(r.bottom) },
              { key: 'h', label: `${t('Duration')} (h)`, align: 'end', value: r => r.hours, render: r => fmt(r.hours, 2) },
              { key: 'v', label: `${t('Average speed')} (${rl})`, align: 'end', value: r => r.speed, render: r => <b>{sp(r.speed)}</b> },
              { key: 'n', label: t('Valid trips'), align: 'end', value: r => r.n },
            ]} />
          </div>
        );
      })()}

      {/* ---------------------------------------------------------- BOP */}
      {show('bop') && (() => {
        const wl = wellsIn([...new Set(sel.map(w => w.well.id))]);
        const avg = (id: string, ty: 'N/U' | 'N/D') => { const g = rows.bp.filter(e => e.wellId === id && e.type === ty); return g.length ? Math.round((g.reduce((s, e) => s + e.hours, 0) / g.length) * 100) / 100 : null; };
        return (
          <div ref={el => { sectionsRef.current.bop = el; }} className="scroll-mt-4 space-y-3">
            <h2 className="text-base font-semibold">{t('BOP N/U and N/D analysis')}</h2>
            <Card title={`${t('Average BOP N/U and N/D duration by well')} (h)`} right={t('a missing bar = Insufficient Data')}>
              {rows.bp.length ? bar(wl.map(w => w.well.name), (['N/U', 'N/D'] as const).map((ty, i) => ({ name: `BOP ${ty}`, color: PALETTE[i + 1], data: wl.map(w => avg(w.well.id, ty)) })), 'h',
                (si, ci) => { const g = rows.bp.filter(e => e.wellId === wl[ci].well.id && e.type === (si === 0 ? 'N/U' : 'N/D')); if (g.length) openBop(g.length === 1 ? g[0] : mergedBop(g)); }) : <NoData t={t} />}
            </Card>
            <Table title={t('BOP N/U and N/D')} t={t} rows={rows.bp} onRow={openBop} text={e => `${e.wellName} ${e.type} ${e.config ?? ''}`} columns={[
              { key: 'w', label: t('Well'), value: e => e.wellName },
              { key: 'ty', label: t('Operation'), value: e => e.type },
              { key: 's', label: t('Section'), value: e => e.sectionNo ?? 99, render: e => secName(e.holeSize, e.sectionNo) },
              { key: 'a', label: `${t('Start')} (${t('Baghdad')})`, value: e => e.start, render: e => fmtDateTime(e.start) },
              { key: 'b', label: `${t('End')} (${t('Baghdad')})`, value: e => e.end, render: e => fmtDateTime(e.end) },
              { key: 'h', label: `${t('Total duration')} (h)`, align: 'end', value: e => e.hours, render: e => <b>{fmt(e.hours, 2)}</b> },
              { key: 'nt', label: `${t('Net entry time')} (h)`, align: 'end', value: e => e.netHours, render: e => fmt(e.netHours, 2) },
              { key: 'c', label: t('BOP configuration'), value: e => e.config, render: e => e.config ?? <span className="text-mute">{t('Not available')}</span> },
              { key: 'n', label: t('Entries'), align: 'end', value: e => e.n },
            ]} />
            {wl.filter(w => !rows.bp.some(e => e.wellId === w.well.id && e.type === 'N/D')).length > 0 && (
              <p className="text-xs text-mute">{t('BOP N/D: Insufficient Data for')} {wl.filter(w => !rows.bp.some(e => e.wellId === w.well.id && e.type === 'N/D')).map(w => w.well.name).join(', ')} — {t('no entry is classified as Nipple down B.O.P in their reports.')}</p>)}
          </div>
        );
      })()}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ''} wide>
        {detail && <DetailView d={detail} t={t} U={U} />}
      </Modal>
    </div>
  );
}

/** Bar chart whose click shows the underlying records; the click handler always sees the current rows. */
function Bars({ cats, series, unit, onPick, horizontal, t }: { cats: string[]; series: { name: string; data: (number | null)[]; color?: string }[]; unit: string; onPick: (si: number, ci: number) => void; horizontal: boolean; t: (s: string) => string }) {
  const pick = useRef(onPick);
  pick.current = onPick;
  const opt = useMemo(() => chartBase({
    legend: { show: series.length > 1, top: 0, textStyle: { color: '#8499ae', fontSize: 11 }, type: 'scroll' },
    grid: { left: 8, right: 16, top: series.length > 1 ? 30 : 12, bottom: 8, containLabel: true },
    tooltip: { trigger: 'item', backgroundColor: '#0b1826', borderColor: '#22364b', textStyle: { color: '#dde8f3', fontSize: 12 },
      formatter: (p: { seriesName: string; name: string; value: number | null; marker: string }) => `${p.marker}${p.seriesName} · ${p.name}<br/><b>${p.value == null ? '—' : (Math.round(p.value * 10) / 10).toLocaleString('en-US')}</b> ${unit}<br/><span style="color:#8499ae">${t('Click for the underlying records')}</span>` },
    [horizontal ? 'yAxis' : 'xAxis']: { type: 'category', data: cats, inverse: horizontal, ...axis({ axisLabel: { color: '#8499ae', fontSize: 10, interval: 0, hideOverlap: !horizontal, rotate: !horizontal && cats.length > 6 ? 30 : 0 } }) },
    [horizontal ? 'xAxis' : 'yAxis']: { type: 'value', name: unit, ...axis() },
    series: series.map((x, i) => ({ type: 'bar', name: x.name, data: x.data, barMaxWidth: 26, itemStyle: { color: x.color ?? PALETTE[i % PALETTE.length], borderRadius: 2 }, emphasis: { focus: 'series' } })),
  }), [cats, series, unit, horizontal, t]);
  return <EChart option={opt} height={horizontal ? Math.max(220, cats.length * (series.length > 2 ? 26 : 20) + 60) : 280}
    onReady={c => c.on('click', (p: { seriesIndex?: number; dataIndex?: number }) => { if (p.seriesIndex != null && p.dataIndex != null) pick.current(p.seriesIndex, p.dataIndex); })} />;
}

/** Several rows of one well shown together (a chart bar per well): their records, with the weighted figure. */
function merged(g: TripRow[]): TripRow {
  const distance = g.reduce((s, r) => s + r.distance, 0), hours = g.reduce((s, r) => s + r.hours, 0);
  return { ...g[0], key: g.map(r => r.key).join('+'), bhaRunId: null, bhaRunNo: null, bhaType: null, holeSize: null, sectionNo: null, casingOd: null, distance, hours, speed: hours > 0 ? distance / hours : null, n: g.reduce((s, r) => s + r.n, 0),
    top: Math.min(...g.map(r => r.top ?? Infinity)), bottom: Math.max(...g.map(r => r.bottom ?? -Infinity)),
    calc: { formula: g[0].calc.formula + ' (all rows of this well and type together)', included: g.flatMap(r => r.calc.included), excluded: g.flatMap(r => r.calc.excluded) } };
}
function mergedBop(g: BopEvent[]): BopEvent {
  return { ...g[0], hours: g.reduce((s, e) => s + e.hours, 0) / g.length, netHours: g.reduce((s, e) => s + e.netHours, 0) / g.length, n: g.reduce((s, e) => s + e.n, 0),
    end: g[g.length - 1].end, calc: { formula: `Mean of ${g.length} events. ${g[0].calc.formula}`, included: g.flatMap(e => e.calc.included), excluded: g.flatMap(e => e.calc.excluded) } };
}

function DetailView({ d, t, U }: { d: Detail; t: (s: string) => string; U: ReturnType<typeof usePrefs>['U'] }) {
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-baseline gap-3"><span className="num text-2xl font-semibold">{d.value}</span><span className="text-mute">{d.sub}</span></div>
      <div className="rounded-md border border-line bg-panel2/50 p-3"><div className="text-[11px] font-semibold uppercase tracking-wide text-mute">{t('Calculation')}</div><p className="mt-1">{d.calc.formula}</p></div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-mute">{t('Included records')} ({d.calc.included.length})</div>
        <div className="max-h-72 overflow-auto rounded border border-line">
          <table className="w-full text-xs"><thead className="sticky top-0 bg-panel"><tr className="text-mute"><th className="px-2 py-1 text-start">{t('Entry')}</th><th className="px-2 py-1 text-start">{t('Start')} – {t('End')} ({t('Baghdad')})</th><th className="px-2 py-1 text-end">{t('Depth')} ({U.dl})</th><th className="px-2 py-1 text-start">{t('Values')}</th><th className="px-2 py-1 text-start">{t('Source')}</th></tr></thead>
            <tbody>{d.calc.included.map((r, i) => (
              <tr key={i} className="border-t border-line/50 align-top"><td className="px-2 py-1">{r.label || '—'}</td><td className="num px-2 py-1 whitespace-nowrap">{r.t0 != null ? fmtDateTime(r.t0) : '—'}{r.t1 != null ? ` → ${fmtDateTime(r.t1).slice(11)}` : ''}</td>
                <td className="num px-2 py-1 text-end whitespace-nowrap">{r.md0 != null ? `${U.fd(r.md0)} → ${U.fd(r.md1)}` : '—'}</td>
                <td className="px-2 py-1">{Object.entries(r.values).map(([k, v]) => <span key={k} className="me-2 inline-block"><span className="text-mute">{k}:</span> {typeof v === 'number' ? v.toLocaleString('en-US') : v ?? '—'}</span>)}</td>
                <td className="num px-2 py-1 text-[11px] text-mute" dir="ltr">{r.src ?? '—'}</td></tr>))}</tbody></table>
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-mute">{t('Excluded records and reasons')} ({d.calc.excluded.length})</div>
        {d.calc.excluded.length ? <ul className="max-h-48 space-y-1 overflow-auto text-xs">{d.calc.excluded.map((e, i) => (
          <li key={i} className="rounded border border-line/60 px-2 py-1"><span className="num text-mute">{e.t != null ? fmtDateTime(e.t) : ''}</span> {e.label} — <span className="text-yellow-200">{e.reason}</span> <span className="num text-[11px] text-mute" dir="ltr">{e.src ?? ''}</span></li>))}</ul>
          : <p className="text-xs text-mute">{t('None')}</p>}
      </div>
    </div>
  );
}

function Table<T>({ title, rows, columns, onRow, text, t }: { title: string; rows: T[]; columns: Parameters<typeof DataTable<T>>[0]['columns']; onRow: (r: T) => void; text: (r: T) => string; t: (s: string) => string }) {
  const [q, setQ] = useState('');
  const shown = q.trim() ? rows.filter(r => text(r).toLowerCase().includes(q.trim().toLowerCase())) : rows;
  return (
    <Card title={title} pad={false} right={<Input className="h-7 w-44 text-xs" placeholder={t('Search…')} value={q} onChange={e => setQ(e.target.value)} />}>
      <DataTable dense rows={shown} columns={columns} onRowClick={onRow} rowKey={(r, i) => String((r as { key?: string }).key ?? i)} empty={<span className="text-mute">{t('Insufficient Data')}</span>} />
      {shown.length > 0 && <p className="px-3 py-1.5 text-[11px] text-mute">{t('Click a row for its source records and calculation.')}</p>}
    </Card>
  );
}
const Avail = ({ label, children, t }: { label: string; children: ReactNode; t: (s: string) => string }) => (
  <div className="rounded-md border border-line p-2.5"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-mute">{label}</div>{children ?? <span className={cx('text-yellow-200')}>{t('Data Not Available')}</span>}</div>
);
const NoData = ({ t }: { t: (s: string) => string }) => <p className="py-8 text-center text-[13px] text-yellow-200">{t('Insufficient Data')}</p>;
