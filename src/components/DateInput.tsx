// Date / date-time field with the app's own calendar, in the interface language (English or Arabic).
// The browser's built-in date input shows its placeholder and calendar in the browser's language, not the app's, and mixes
// right-to-left text into left-to-right fields; this field never does. Values use the same strings as the native inputs:
// "YYYY-MM-DD" (date) or "YYYY-MM-DDTHH:mm" (date and time), so it can replace them directly.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { usePrefs } from '../lib/context';
import { cx, field } from './ui';
import { wallClock } from '../lib/time';

const pad = (n: number) => String(n).padStart(2, '0');
const parse = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v ?? '');
  return m ? { y: +m[1], mo: +m[2], d: +m[3], h: m[4] != null ? +m[4] : 0, mi: m[5] != null ? +m[5] : 0 } : null;
};

export function DateInput({ value, onChange, withTime = false, className, title, ariaLabel }: {
  value: string; onChange: (v: string) => void; withTime?: boolean; className?: string; title?: string; ariaLabel?: string;
}) {
  const { t, lang } = usePrefs();
  const [open, setOpen] = useState(false);
  const cur = parse(value);
  const now = wallClock(Date.now());   // today in Baghdad time, like every date in the app
  const [view, setView] = useState({ y: cur?.y ?? now.y, mo: cur?.mo ?? now.mo });
  const [time, setTime] = useState({ h: cur?.h ?? 0, mi: cur?.mi ?? 0 });
  const box = useRef<HTMLDivElement>(null);

  // reopen on the selected month; close on an outside click or Escape
  useEffect(() => { if (open) { const c = parse(value); setView({ y: c?.y ?? now.y, mo: c?.mo ?? now.mo }); setTime({ h: c?.h ?? 0, mi: c?.mi ?? 0 }); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);

  // month and weekday names in the interface language (Arabic month names as used in Iraq), always with Latin digits
  const locale = lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-US';
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2024, i, 1))), [locale]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(Date.UTC(2024, 0, 7 + i))), [locale]);   // 7 Jan 2024 = Sunday

  const first = new Date(Date.UTC(view.y, view.mo - 1, 1)).getUTCDay(), count = new Date(Date.UTC(view.y, view.mo, 0)).getUTCDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const years = Array.from({ length: now.y + 6 - 1980 }, (_, i) => 1980 + i);
  const shift = (n: number) => setView(v => { const m = v.mo - 1 + n; return { y: v.y + Math.floor(m / 12), mo: ((m % 12) + 12) % 12 + 1 }; });
  const emit = (y: number, mo: number, d: number, tm = time) => onChange(`${y}-${pad(mo)}-${pad(d)}${withTime ? `T${pad(tm.h)}:${pad(tm.mi)}` : ''}`);
  const pick = (d: number) => { emit(view.y, view.mo, d); if (!withTime) setOpen(false); };
  const today = () => { const n = wallClock(Date.now()); const tm = { h: n.h, mi: n.mi }; setTime(tm); setView({ y: n.y, mo: n.mo }); emit(n.y, n.mo, n.d, tm); if (!withTime) setOpen(false); };
  const setT = (tm: { h: number; mi: number }) => { setTime(tm); if (cur) emit(cur.y, cur.mo, cur.d, tm); };
  const shown = cur ? `${cur.y}-${pad(cur.mo)}-${pad(cur.d)}${withTime ? ` ${pad(cur.h)}:${pad(cur.mi)}` : ''}` : '';
  const small = 'h-7 rounded border border-line bg-bg/70 px-1 text-xs';

  return (
    <div ref={box} className={cx('relative', className?.match(/(^|\s)w-\S+/)?.[0])}>
      <button type="button" title={title} aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className={cx(field(className), 'flex items-center gap-2 text-start')}>
        <CalendarDays size={15} className="shrink-0 text-mute" />
        {shown ? <span className="num flex-1" dir="ltr">{shown}</span> : <span className="flex-1 text-mute">{t(withTime ? 'Select date and time' : 'Select date')}</span>}
        {shown && <span role="button" tabIndex={-1} aria-label={t('Clear')} className="rounded p-0.5 text-mute hover:text-ink" onClick={e => { e.stopPropagation(); onChange(''); }}><X size={13} /></span>}
      </button>
      {open && (
        <div role="dialog" className="absolute start-0 top-full z-50 mt-1 w-72 rounded-lg border border-line bg-panel p-3 shadow-2xl">
          <div className="flex items-center gap-1">
            <button type="button" className="rounded p-1 text-mute hover:bg-white/5 hover:text-ink" aria-label={t('Previous month')} onClick={() => shift(-1)}>{lang === 'ar' ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
            <select className={cx(small, 'flex-1')} aria-label={t('Month')} value={view.mo} onChange={e => setView(v => ({ ...v, mo: +e.target.value }))}>{months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select>
            <select className={cx(small, 'num w-20')} aria-label={t('Year')} value={view.y} onChange={e => setView(v => ({ ...v, y: +e.target.value }))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
            <button type="button" className="rounded p-1 text-mute hover:bg-white/5 hover:text-ink" aria-label={t('Next month')} onClick={() => shift(1)}>{lang === 'ar' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-0.5 text-center text-[11px] text-mute">{days.map((d, i) => <div key={i} className="py-1">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {cells.map((d, i) => d == null ? <div key={i} /> : (
              <button key={i} type="button" onClick={() => pick(d)}
                className={cx('num h-8 rounded text-xs hover:bg-cyan-500/20',
                  cur && cur.y === view.y && cur.mo === view.mo && cur.d === d ? 'bg-cyan-600 font-semibold text-white' : '',
                  now.y === view.y && now.mo === view.mo && now.d === d && 'ring-1 ring-cyan-500/60')}>{d}</button>))}
          </div>
          {withTime && (
            <div className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-xs" dir="ltr">
              <span className="text-mute">{t('Time')}</span>
              <select className={cx(small, 'num')} aria-label={t('Hour')} value={time.h} onChange={e => setT({ ...time, h: +e.target.value })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{pad(h)}</option>)}</select>
              <span>:</span>
              <select className={cx(small, 'num')} aria-label={t('Minute')} value={time.mi} onChange={e => setT({ ...time, mi: +e.target.value })}>{Array.from({ length: 60 }, (_, m) => <option key={m} value={m}>{pad(m)}</option>)}</select>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-xs">
            <button type="button" className="text-cyan-300 hover:underline" onClick={today}>{t(withTime ? 'Now' : 'Today')}</button>
            <div className="flex gap-3">
              <button type="button" className="text-mute hover:text-ink" onClick={() => { onChange(''); setOpen(false); }}>{t('Clear')}</button>
              <button type="button" className="font-semibold text-ink hover:underline" onClick={() => setOpen(false)}>{t('Done')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
