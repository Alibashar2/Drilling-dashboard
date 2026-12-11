import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, GripVertical, ListOrdered, Search } from 'lucide-react';
import * as repo from '../db/repo';
import { useAuth, usePrefs } from '../lib/context';
import { mergeVisibleOrder, moveItem, orderByRanks, toRanks, WELL_ORDER_KEY, type Ranks } from '../lib/wellOrder';
import { loadCore } from '../lib/data';
import type { WellSummary } from '../lib/kpi';
import { fmt } from '../lib/units';
import { summaryCols, summaryRow } from '../lib/reports';
import { ExportButtons } from '../components/ReportView';
import { Badge, Button, Card, cx, DataTable, Empty, Input, Notice, PageHeader, Select, Spinner, useAction, useAsync, type Column } from '../components/ui';

export const STATUS_BADGE = { planned: 'gray', active: 'green', completed: 'cyan' } as const;

export default function Wells() {
  const { t, U } = usePrefs();
  const nav = useNavigate();
  const { canWrite } = useAuth();
  // the custom order is a shared setting (like the alert settings): Engineers and Administrators edit it, everyone sees it
  const { data: loaded, loading, error, reload } = useAsync(async () => {
    const [core, ord] = await Promise.all([loadCore(), repo.getSetting<{ ranks: Ranks }>(WELL_ORDER_KEY, { ranks: {} })]);
    return { core, ranks: ord.ranks ?? {} };
  }, []);
  const data = loaded?.core;
  const ranks = loaded?.ranks ?? {};
  const [q, setQ] = useState(''), [status, setStatus] = useState(''), [field, setField] = useState('');
  const [sortedBy, setSortedBy] = useState<string | null>(null), [tableKey, setTableKey] = useState(0);
  const [draft, setDraft] = useState<string[] | null>(null);   // visible well ids while reordering
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const save = useAction();

  const ordered = useMemo(() => orderByRanks(data?.summaries ?? [], s => s.well.id, ranks), [data, ranks]);
  const hasCustom = Object.keys(ranks).length > 0;
  const rows = useMemo(() => ordered.filter(s =>
    (!status || s.well.status === status) && (!field || s.well.field === field) &&
    (!q || `${s.well.name} ${s.well.well_code} ${s.well.field} ${s.well.location}`.toLowerCase().includes(q.toLowerCase()))), [ordered, q, status, field]);
  const byId = useMemo(() => new Map(ordered.map(s => [s.well.id, s])), [ordered]);
  const backToCustom = () => { setSortedBy(null); setTableKey(k => k + 1); };
  const startReorder = () => { backToCustom(); setNote(null); setDraft(rows.map(s => s.well.id)); };
  const saveOrder = () => save.run(async () => {
    // only the visible wells were rearranged; wells hidden by search or filters keep their places
    const full = mergeVisibleOrder(ordered.map(s => s.well.id), draft!);
    await repo.setSetting(WELL_ORDER_KEY, { ranks: toRanks(full) });
    setDraft(null); setNote(t('Custom order saved.')); reload();
  });
  // pointer dragging (mouse, touch and pen alike): press a row, move it, release it at the new position
  const listRef = useRef<HTMLOListElement>(null);
  const overAt = (y: number) => {
    const items = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const i = items.findIndex(el => y < el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2);
    return i < 0 ? items.length - 1 : i;
  };
  const onDown = (e: PointerEvent<HTMLLIElement>, i: number) => {
    if ((e.target as HTMLElement).closest('button') || e.button > 0) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, over: i });
  };
  const onMove = (e: PointerEvent<HTMLLIElement>) => { if (drag) { const over = overAt(e.clientY); if (over !== drag.over) setDrag({ ...drag, over }); } };
  const onUp = () => { if (drag && draft && drag.over !== drag.from) setDraft(moveItem(draft, drag.from, drag.over)); setDrag(null); };
  const fields = [...new Set((data?.wells ?? []).map(w => w.field).filter(Boolean))] as string[];

  const columns: Column<WellSummary>[] = [
    { key: 'name', label: t('Well Name'), value: s => s.well.name, render: s => <span className="font-medium text-cyan-200">{s.well.name}{s.well.is_demo && <Badge color="magenta" className="ms-2">{t('Sample')}</Badge>}</span> },
    { key: 'code', label: t('Well ID'), value: s => s.well.well_code },
    { key: 'field', label: t('Field'), value: s => s.well.field },
    { key: 'loc', label: t('Location'), value: s => s.well.location },
    { key: 'spud', label: t('Spud Date'), value: s => String(s.well.spud_date ?? '').slice(0, 10) || null },
    { key: 'comp', label: t('Completion Date'), value: s => String(s.well.completion_date ?? '').slice(0, 10) || null },
    { key: 'depth', label: `${t('Final Depth')} (${U.dl})`, align: 'end', value: s => s.finalDepth, render: s => U.fd(s.finalDepth) },
    { key: 'days', label: t('Total Drilling Days'), align: 'end', value: s => s.days, render: s => (s.finalDepth == null ? '—' : fmt(s.days, 1)) },
    { key: 'rop', label: `${t('Average ROP')} (${U.rl})`, align: 'end', value: s => s.avgRop, render: s => U.fr(s.avgRop) },
    { key: 'npt', label: `${t('Total NPT')} (h)`, align: 'end', value: s => s.nptHours, render: s => (s.finalDepth == null ? '—' : fmt(s.nptHours, 1)) },
    { key: 'prob', label: t('Recorded Problems'), align: 'end', value: s => s.problems },
    { key: 'status', label: t('Well Status'), value: s => s.well.status, render: s => <Badge color={STATUS_BADGE[s.well.status]}>{t(s.well.status)}</Badge> },
  ];

  if (loading && !data) return <Spinner label={t('Loading…')} />;
  if (error) return <Notice kind="error">{error}</Notice>;
  const reordering = draft != null;
  return (
    <div>
      <PageHeader title={t('Historical Wells')} subtitle={t('All wells in the database. Select a well to open its full record.')}
        actions={<>
          {canWrite && !reordering && data!.wells.length > 1 && <Button onClick={startReorder}><ListOrdered size={14} />{t('Reorder wells')}</Button>}
          <ExportButtons doc={() => ({ title: 'Historical Wells', meta: [['Wells listed', String(rows.length)]], tables: [{ heading: 'Wells', columns: summaryCols(U), rows: rows.map(s => summaryRow(s, U)) }] })} />
        </>} />
      {note && <Notice kind="ok" className="mb-3">{note}</Notice>}
      {save.error && <Notice kind="error" className="mb-3">{save.error}</Notice>}
      {!data!.wells.length ? <Empty title={t('No wells in the database yet')} text={t('Add a well, or load the sample dataset from Home or Settings.')} /> : (
        <Card pad={false}>
          <div className="flex flex-wrap items-center gap-2 p-3">
            <div className="relative min-w-52 flex-1"><Search size={14} className="absolute start-2.5 top-2.5 text-mute" /><Input className="ps-8" disabled={reordering} placeholder={t('Search by name, ID, field or location')} value={q} onChange={e => setQ(e.target.value)} /></div>
            <Select className="w-40" disabled={reordering} aria-label={t('Well Status')} value={status} onChange={e => setStatus(e.target.value)}><option value="">{t('All statuses')}</option>{(['planned', 'active', 'completed'] as const).map(s => <option key={s} value={s}>{t(s)}</option>)}</Select>
            <Select className="w-44" disabled={reordering} aria-label={t('Field')} value={field} onChange={e => setField(e.target.value)}><option value="">{t('All fields')}</option>{fields.map(f => <option key={f}>{f}</option>)}</Select>
            {!reordering && (sortedBy
              ? <Button size="sm" onClick={backToCustom}>{t(hasCustom ? 'Back to custom order' : 'Back to default order')}</Button>
              : hasCustom && <Badge color="cyan">{t('Custom order')}</Badge>)}
          </div>
          {reordering ? (
            <div className="border-t border-cyan-500/40 bg-cyan-500/5">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <Badge color="cyan">{t('Reordering')}</Badge>
                <span className="text-mute">{t('Drag a well by its handle to a new position, or use the arrows. Wells hidden by search or filters keep their places.')}</span>
                <span className="flex-1" />
                <Button size="sm" onClick={() => setDraft(null)} disabled={save.busy}>{t('Cancel')}</Button>
                <Button size="sm" variant="primary" onClick={saveOrder} disabled={save.busy}>{save.busy ? t('Saving…') : t('Save order')}</Button>
              </div>
              <ol ref={listRef} className="divide-y divide-line/60" aria-label={t('Well order')}>
                {draft.map((id, i) => {
                  const s = byId.get(id)!;
                  return (
                    <li key={id} onPointerDown={e => onDown(e, i)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}
                      className={cx('flex cursor-grab touch-none select-none items-center gap-3 px-3 py-2 text-[13px] active:cursor-grabbing', drag?.from === i && 'bg-cyan-500/10',
                        drag?.from === i && 'opacity-60', drag && drag.over === i && drag.from !== i && (drag.from < i ? 'border-b-2 border-b-cyan-400' : 'border-t-2 border-t-cyan-400'))}>
                      <GripVertical size={16} className="shrink-0 text-mute" aria-hidden />
                      <span className="num w-6 text-end text-mute">{i + 1}</span>
                      <span className="flex-1 font-medium text-cyan-200">{s.well.name}{s.well.is_demo && <Badge color="magenta" className="ms-2">{t('Sample')}</Badge>}</span>
                      <span className="hidden text-mute sm:inline">{s.well.well_code}{s.well.field ? ` · ${s.well.field}` : ''}</span>
                      <Badge color={STATUS_BADGE[s.well.status]}>{t(s.well.status)}</Badge>
                      <span className="flex gap-0.5">
                        <button type="button" className="rounded p-1 text-mute hover:bg-white/5 hover:text-ink disabled:opacity-30" disabled={i === 0} aria-label={`${t('Move up')}: ${s.well.name}`} onClick={() => setDraft(moveItem(draft, i, i - 1))}><ArrowUp size={14} /></button>
                        <button type="button" className="rounded p-1 text-mute hover:bg-white/5 hover:text-ink disabled:opacity-30" disabled={i === draft.length - 1} aria-label={`${t('Move down')}: ${s.well.name}`} onClick={() => setDraft(moveItem(draft, i, i + 1))}><ArrowDown size={14} /></button>
                      </span>
                    </li>);
                })}
              </ol>
            </div>
          ) : (
            <DataTable key={tableKey} columns={columns} rows={rows} rowKey={s => s.well.id} onRowClick={s => nav(`/wells/${s.well.id}`)} onSort={setSortedBy} empty={t('No wells match the filters')} />
          )}
        </Card>
      )}
    </div>
  );
}
