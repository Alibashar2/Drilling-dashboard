import { useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import * as repo from '../db/repo';
import { useAuth, usePrefs } from '../lib/context';
import { loadCore } from '../lib/data';
import { buildProblems } from '../lib/reports';
import { STATUS_LABEL, type DrillingProblem, type ProblemStatus } from '../lib/types';
import { fmt, fmtDateTime } from '../lib/units';
import { ProblemForm, ProblemReport } from '../components/ProblemPanels';
import { ExportButtons } from '../components/ReportView';
import { Button, Card, DataTable, Input, Modal, Notice, PageHeader, Select, Spinner, useAsync } from '../components/ui';

export default function Problems() {
  const { t, U } = usePrefs();
  const { canWrite } = useAuth();
  const { data, loading, error, reload } = useAsync(async () => ({ core: await loadCore(), actions: await repo.listActions() }), []);
  const [f, setF] = useState({ well: '', cat: '', status: '', q: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<DrillingProblem> | null>(null);

  // categories offered in the filter: only those with problem records in the selected well (all wells: anywhere)
  const catOptions = useMemo(() => {
    if (!data) return [];
    const used = new Set(data.core.problems.filter(p => !f.well || p.well_id === f.well).map(p => p.category_id));
    return data.core.categories.filter(c => used.has(c.id));
  }, [data, f.well]);
  // a category with no record in the newly selected well (or no longer any record) falls back to "All categories"
  useEffect(() => { if (data && f.cat && !catOptions.some(c => c.id === f.cat)) setF(x => ({ ...x, cat: '' })); }, [data, f.cat, catOptions]);

  const rows = useMemo(() => (data?.core.problems ?? []).filter(p =>
    (!f.well || p.well_id === f.well) && (!f.cat || p.category_id === f.cat) && (!f.status || p.status === f.status) &&
    (!f.q || `${p.problem_code} ${p.description} ${p.formation_name} ${p.root_cause} ${p.lessons_learned}`.toLowerCase().includes(f.q.toLowerCase()))), [data, f]);

  if (loading && !data) return <Spinner label={t('Loading…')} />;
  if (error || !data) return <Notice kind="error">{error}</Notice>;
  const { core, actions } = data;
  const sel = core.problems.find(p => p.id === open);

  return (
    <div className="space-y-4">
      <PageHeader title={t('Problems & Lessons Learned')} subtitle={t('Central register of drilling problems from every well. Detected anomalies, suspected problems and engineer-confirmed events are kept distinct.')}
        actions={<>
          <ExportButtons doc={() => buildProblems(core, f.well ? [f.well] : core.wells.map(w => w.id), actions, U)} />
          {canWrite && core.wells.length > 0 && <Button variant="primary" onClick={() => setForm({ well_id: f.well || core.wells[0].id })}><Plus size={15} />{t('Record a problem')}</Button>}
        </>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(['confirmed', 'suspected', 'anomaly', 'dismissed'] as ProblemStatus[]).map(s => (
          <button key={s} onClick={() => setF({ ...f, status: f.status === s ? '' : s })} aria-pressed={f.status === s} className={`rounded-md border bg-panel2/60 px-3 py-2.5 text-start hover:border-slate-500 ${f.status === s ? 'border-cyan-500/70' : 'border-line'}`}>
            <div className="text-[11px] text-mute">{t(STATUS_LABEL[s])}</div><div className="num text-xl font-semibold">{core.problems.filter(p => p.status === s).length}</div>
          </button>))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1"><Search size={14} className="absolute start-2.5 top-2.5 text-mute" /><Input className="ps-8" placeholder={t('Search description, formation, root cause, lessons')} value={f.q} onChange={e => setF({ ...f, q: e.target.value })} /></div>
        <Select className="w-44" aria-label={t('Well')} value={f.well} onChange={e => { const well = e.target.value; setF({ ...f, well, cat: f.cat && core.problems.some(p => p.category_id === f.cat && (!well || p.well_id === well)) ? f.cat : '' }); }}><option value="">{t('All wells')}</option>{core.wells.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        <Select className="w-48" aria-label={t('Problem category')} value={f.cat} onChange={e => setF({ ...f, cat: e.target.value })}><option value="">{t('All categories')}</option>{catOptions.map(c => <option key={c.id} value={c.id}>{t(c.name)}</option>)}</Select>
      </div>

      <Card pad={false}>
        <DataTable rowKey={p => p.id} rows={rows} onRowClick={p => setOpen(p.id)} empty={f.well && !core.problems.some(p => p.well_id === f.well) ? t('No problems are recorded for this well.') : t('No problems match the filters')} columns={[
          { key: 'id', label: t('Problem ID'), value: p => p.problem_code, className: 'num text-xs text-mute whitespace-nowrap' },
          { key: 'w', label: t('Well'), value: p => core.well.get(p.well_id)?.name },
          { key: 'c', label: t('Problem category'), value: p => core.cat.get(p.category_id)?.name, render: p => <span className="font-medium">{t(core.cat.get(p.category_id)?.name ?? '')}</span> },
          { key: 'dt', label: t('Date and time'), value: p => p.occurred_at, render: p => <span className="num whitespace-nowrap">{fmtDateTime(p.occurred_at)}</span> },
          { key: 'md', label: `MD (${U.dl})`, align: 'end', value: p => p.md_top_ft, render: p => U.fd(p.md_top_ft) },
          { key: 'tvd', label: `TVD (${U.dl})`, align: 'end', value: p => p.tvd_ft, render: p => U.fd(p.tvd_ft) },
          { key: 'f', label: t('Formation'), value: p => p.formation_name },
          { key: 'hs', label: `${t('Hole Size')} (in)`, align: 'end', value: p => p.hole_size_in },
          { key: 'npt', label: 'NPT (h)', align: 'end', value: p => p.npt_hours, render: p => fmt(p.npt_hours, 1) },
        ]} />
      </Card>

      <Modal open={!!sel} onClose={() => setOpen(null)} title={t('Problem report')} wide>
        {sel && <ProblemReport problem={sel} well={core.well.get(sel.well_id)} category={core.cat.get(sel.category_id)} onChanged={() => { setOpen(null); reload(); }} onEdit={() => { setForm(sel); setOpen(null); }} />}
      </Modal>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? t('Edit problem') : t('Record a problem')} wide>
        {form && <ProblemForm wells={core.wells} categories={core.categories} initial={form} onCancel={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      </Modal>
    </div>
  );
}
