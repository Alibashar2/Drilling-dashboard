// One parameter chart of the Well Comparison page, drawn as a well log: the parameter value runs across the top, measured
// depth (or time) runs down the chart, increasing downward. It owns its ECharts instance so that its scrolling, zoom and
// selection are independent of the other charts; the page synchronises them only when the user asks for it.
//
// The chart shows a depth window at a readable scale (the whole well is not squeezed into the chart height) and scrolls
// through the well: wheel over the plot = scroll the depth (the page takes over only at the top or bottom of the well),
// Ctrl + wheel = zoom at the pointer, drag = pan, the slider on the right = scrollbar (also for touch screens).
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { axis as axisStyle, chartBase } from './EChart';
import { nearestIndex, PARAM, type AxisMode, type ParamKey, type PointSel, type Pt, type WellSeries } from '../lib/pointAnalysis';
import { matchPoint } from '../lib/pointAnalysis';
import type { Units } from '../lib/units';

export interface ZoomRange { startValue: number; endValue: number }
export interface ChartHandle { setZoom(r: ZoomRange | null): void }
export interface ChartSeries { ws: WellSeries; pts: Pt[] }

const SEL_ID = '__selection';
const coarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
/** Default vertical scale of the log, per screen pixel: about 5 ft (1.5 m) of depth, or 0.1 h of time. */
export const logScale = (axis: AxisMode, depthUnit: 'ft' | 'm') => (axis === 'depth' ? (depthUnit === 'm' ? 1.5 : 5) : 0.1 / 24);
/** The window shown first: from the top of the data, as deep as the chart height allows at the log scale. */
export function defaultWindow(ext: [number, number], heightPx: number, perPx: number): ZoomRange {
  const [lo, hi] = ext;
  return { startValue: lo, endValue: Math.min(hi, lo + Math.max(heightPx, 120) * perPx) };
}

export function ParamChart({ p, series, axis, U, t, sel, isOrigin, tol, zoom, onPick, onStep, onClear, onZoom, register, label }: {
  p: ParamKey; series: ChartSeries[]; axis: AxisMode; U: Units; t: (s: string) => string;
  sel: PointSel | null; isOrigin: boolean; tol: (ws: WellSeries) => number; zoom: ZoomRange | null;
  onPick: (p: ParamKey, key: number, wellId: string) => void; onStep: (p: ParamKey, dir: -1 | 1) => void; onClear: (p: ParamKey) => void;
  onZoom: (p: ParamKey, r: ZoomRange) => void; register: (p: ParamKey, h: ChartHandle | null) => void; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const symbolsRef = useRef<() => void>(() => undefined);
  // the latest props, read by the ECharts event handlers that are bound once
  const live = useRef({ series, axis, U, onPick, onZoom, p, ext: [0, 0] as [number, number] });
  live.current = { ...live.current, series, axis, U, onPick, onZoom, p };

  // display conversions: depth -> display unit, time -> days; ROP follows the depth unit
  const kd = (k: number) => (axis === 'depth' ? U.d(k)! : k / 24);
  const vd = (v: number) => (p === 'rop' ? U.r(v)! : v);

  useEffect(() => {
    const c = echarts.init(ref.current!);
    inst.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current!);
    const range = (): [number, number] | null => {
      const dz = (c.getOption() as { dataZoom?: { startValue?: number; endValue?: number }[] }).dataZoom?.[0];
      return dz?.startValue != null && dz.endValue != null ? [dz.startValue, dz.endValue] : null;
    };
    const setRange = (a: number, b: number) => {
      const [lo, hi] = live.current.ext;
      if (!(hi > lo)) return;
      const w = Math.min(Math.max(b - a, (hi - lo) / 2000), hi - lo);
      a = Math.max(lo, Math.min(a, hi - w));
      c.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, startValue: a, endValue: a + w });
    };
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      const rect = el.getBoundingClientRect(), px = [e.clientX - rect.left, e.clientY - rect.top];
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || !c.containPixel({ gridIndex: 0 }, px)) return;   // outside the plot: the page scrolls
      const r = range();
      if (!r) return;
      const [a, b] = r, w = b - a, [lo, hi] = live.current.ext;
      if (e.ctrlKey) {
        e.preventDefault();
        const yv = (c.convertFromPixel({ gridIndex: 0 }, px) as number[])[1], nw = w * (e.deltaY > 0 ? 1.25 : 0.8);
        setRange(yv - ((yv - a) * nw) / w, yv - ((yv - a) * nw) / w + nw);
        return;
      }
      // scroll the depth; at the top or the bottom of the well the wheel goes on to the page
      const eps = (hi - lo) * 1e-6;
      if ((e.deltaY < 0 && a <= lo + eps) || (e.deltaY > 0 && b >= hi - eps)) return;
      e.preventDefault();
      const step = (e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * rect.height : e.deltaY) / Math.max(rect.height, 1) * w;
      setRange(a + step, b + step);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    let down: [number, number] | null = null;
    let drag: { y: number; r: [number, number]; gh: number } | null = null, raf = 0;
    c.getZr().on('mousedown', e => {
      down = [e.offsetX, e.offsetY];
      if (coarsePointer() || !c.containPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])) return;
      const r = range();
      if (!r) return;
      const gh = Math.abs((c.convertToPixel({ yAxisIndex: 0 }, r[1]) as number) - (c.convertToPixel({ yAxisIndex: 0 }, r[0]) as number));
      if (gh > 0) drag = { y: e.offsetY, r, gh };
    });
    c.getZr().on('mousemove', e => {
      if (!drag) return;
      const dy = e.offsetY - drag.y;
      if (Math.abs(dy) < 3) return;
      // depth increases downward: dragging the log up shows deeper depths
      const d = drag, shift = (-dy / d.gh) * (d.r[1] - d.r[0]);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRange(d.r[0] + shift, d.r[1] + shift));
    });
    const endDrag = () => { drag = null; };
    c.getZr().on('mouseup', endDrag);
    c.getZr().on('globalout', endDrag);
    c.getZr().on('click', e => {
      // a drag to pan is not a selection
      if (down && Math.hypot(e.offsetX - down[0], e.offsetY - down[1]) > 4) return;
      const px = [e.offsetX, e.offsetY];
      if (!c.containPixel({ gridIndex: 0 }, px)) return;
      const L = live.current;
      const yv = (c.convertFromPixel({ gridIndex: 0 }, px) as number[])[1];
      const key = L.axis === 'depth' ? L.U.toFt(yv) : yv * 24;
      // the nearest actual point of any well, measured on screen
      let best: { d: number; key: number; wellId: string } | null = null;
      for (const s of L.series) {
        const i = nearestIndex(s.pts.map(q => q.x), key);
        if (i < 0) continue;
        const q = s.pts[i];
        const pix = c.convertToPixel({ gridIndex: 0 }, [L.p === 'rop' ? L.U.r(q.y)! : q.y, L.axis === 'depth' ? L.U.d(q.x)! : q.x / 24]) as number[];
        const d = Math.hypot(pix[0] - px[0], pix[1] - px[1]);
        if (!best || d < best.d) best = { d, key: q.x, wellId: s.ws.wellId };
      }
      if (best) L.onPick(L.p, best.key, best.wellId);
    });
    // the record points are drawn only when the depth window is close enough to tell them apart
    const symbols = () => {
      const r = range(), L = live.current;
      if (!r) return;
      const k = (x: number) => (L.axis === 'depth' ? L.U.d(x)! : x / 24);
      const show = L.series.every(s => s.pts.filter(q => { const v = k(q.x); return v >= r[0] && v <= r[1]; }).length <= 60);
      c.setOption({ series: L.series.map(s => ({ id: s.ws.wellId, showSymbol: show })) });
    };
    symbolsRef.current = symbols;
    c.on('datazoom', () => {
      const r = range();
      if (r) live.current.onZoom(live.current.p, { startValue: r[0], endValue: r[1] });
      symbols();
    });
    register(p, {
      // silent: a programmatic zoom from navigation sync must not echo back; null = back to the default window at the top
      setZoom: r => {
        const w = r ?? defaultWindow(live.current.ext, el.clientHeight, logScale(live.current.axis, live.current.U.depthUnit));
        c.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, startValue: w.startValue, endValue: w.endValue }, { silent: true } as never);
        symbols();
      },
    });
    return () => { register(p, null); el.removeEventListener('wheel', onWheel); cancelAnimationFrame(raf); ro.disconnect(); c.dispose(); inst.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // base option: data, axes, window. Rebuilt only when the data, axis or units change (not on selection).
  useEffect(() => {
    const c = inst.current;
    if (!c) return;
    const unit = p === 'rop' ? U.rl : PARAM[p].unit;
    const lookup = new Map<string, (Pt | null)[]>();
    const sers = series.map(s => {
      // [value, depth]: the points stay in depth order, so the line joins them from the top of the well down
      const data: ([number | null, number])[] = [], idx: (Pt | null)[] = [];
      const gap = (s.ws.spacing ?? 0) * 10;
      s.pts.forEach((q, i) => {
        // a long stretch without records breaks the line instead of drawing a straight bridge across it
        if (i > 0 && gap > 0 && q.x - s.pts[i - 1].x > gap) { data.push([null, kd((q.x + s.pts[i - 1].x) / 2)]); idx.push(null); }
        data.push([Math.round(vd(q.y) * 100) / 100, kd(q.x)]); idx.push(q);
      });
      lookup.set(s.ws.wellId, idx);
      return {
        id: s.ws.wellId, type: 'line', name: s.ws.name, showSymbol: false, symbol: 'circle', symbolSize: 4, connectNulls: false,
        lineStyle: { width: 1.6, color: s.ws.color }, itemStyle: { color: s.ws.color }, emphasis: { disabled: true }, animation: false,
        // depth spread across a report entry: the point is drawn hollow (points are shown once the depth window is close enough)
        data: data.map((d, i) => (idx[i]?.rec.data_quality === 'interpolated' ? { value: d, symbol: 'emptyCircle' } : d)),
      };
    });
    // data extent on the depth (time) axis, for the default window and for clamping scroll and zoom
    const ks = series.flatMap(s => s.pts.length ? [kd(s.pts[0].x), kd(s.pts[s.pts.length - 1].x)] : []);
    const ext: [number, number] = ks.length ? [Math.min(...ks), Math.max(...ks)] : [0, 0];
    live.current.ext = ext;
    const win = zoom ?? defaultWindow(ext, ref.current?.clientHeight ?? 0, logScale(axis, U.depthUnit));
    const kName = axis === 'depth' ? `MD (${U.dl})` : t('Days since first record');
    const grid = { lineStyle: { color: '#13263a' } };
    c.setOption(chartBase({
      legend: { show: false },
      grid: { left: 6, right: 30, top: 30, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis', confine: true, backgroundColor: '#0b1826', borderColor: '#22364b', textStyle: { color: '#dde8f3', fontSize: 12 },
        axisPointer: { type: 'line', axis: 'y', lineStyle: { color: '#5b7590' } },
        formatter: (ps: { seriesId: string; dataIndex: number; marker: string; seriesName: string }[]) => {
          const rows = ps.filter(q => q.seriesId !== SEL_ID).map(q => {
            const pt = lookup.get(q.seriesId)?.[q.dataIndex];
            if (!pt) return '';
            const at = axis === 'depth' ? `${U.fd(pt.x)} ${U.dl} MD` : `${t('day')} ${(pt.x / 24).toFixed(2)}`;
            return `${q.marker}${q.seriesName}: <b>${(Math.round(vd(pt.y) * 10) / 10).toLocaleString('en-US')}</b> ${unit} <span style="color:#8499ae">@ ${at}${pt.rec.data_quality === 'interpolated' ? ` · ${t('depth spread across report entry')}` : ''}</span>`;
          }).filter(Boolean);
          return rows.join('<br/>') + `<br/><span style="color:#8499ae">${t('Click to select · wheel or drag to scroll the depth · Ctrl + wheel to zoom')}</span>`;
        },
      },
      // the depth axis title in the top corner (the parameter unit is in the chart header)
      graphic: [{ type: 'text', left: 4, top: 2, silent: true, style: { text: `${kName} ↓`, fill: '#8499ae', fontSize: 10 } }],
      // parameter value across the top, scaled to this parameter's own data
      xAxis: { type: 'value', scale: true, position: 'top',
        ...axisStyle({ splitLine: { show: true, ...grid }, axisLabel: { color: '#8499ae', fontSize: 10, hideOverlap: true } }) },
      // depth down the side, increasing downward
      yAxis: { type: 'value', inverse: true, min: 'dataMin', max: 'dataMax',
        ...axisStyle({ splitLine: { show: true, ...grid }, axisLabel: { color: '#8499ae', fontSize: 10, hideOverlap: true, formatter: (v: number) => (axis === 'depth' ? Math.round(v).toLocaleString('en-US') : (Math.round(v * 10) / 10).toLocaleString('en-US')) } }) },
      dataZoom: [
        // the scrollbar of the log; no 'inside' zoom - it would capture the wheel even at the ends of the well (see the handlers above)
        { type: 'slider', yAxisIndex: 0, orient: 'vertical', filterMode: 'none', right: 4, top: 30, bottom: 8, width: 12, borderColor: '#22364b', fillerColor: 'rgba(14,165,196,0.18)',
          backgroundColor: 'transparent', dataBackground: { lineStyle: { color: '#3b536c' }, areaStyle: { color: 'rgba(59,83,108,0.25)' } }, handleSize: '110%', showDetail: false, brushSelect: false,
          startValue: win.startValue, endValue: win.endValue },
      ],
      series: [...sers, { id: SEL_ID, type: 'scatter', name: 'selection', data: [], z: 10, symbolSize: 11, silent: true, tooltip: { show: false } }],
    }) as echarts.EChartsOption, { notMerge: true });
    symbolsRef.current();
    applySel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, axis, U, t]);

  // selection markers: merged into the existing option, so the scroll position and zoom are kept
  const applySel = () => {
    const c = inst.current;
    if (!c) return;
    const data: { value: [number, number]; itemStyle: Record<string, unknown> }[] = [];
    if (sel) for (const s of series) {
      const m = matchPoint(s.pts, sel.key, tol(s.ws), axis);
      if (m.pt && m.status !== 'far') data.push({ value: [vd(m.pt.y), kd(m.pt.x)], itemStyle: { color: s.ws.color, borderColor: '#ffffff', borderWidth: s.ws.wellId === sel.wellId && isOrigin ? 2.5 : 1.5 } });
    }
    c.setOption({ series: [{ id: SEL_ID, data, markLine: sel ? { silent: true, symbol: 'none', label: { show: false }, data: [{ yAxis: kd(sel.key) }], lineStyle: { color: isOrigin ? '#e2e8f0' : '#94a3b8', type: isOrigin ? 'solid' : 'dashed', width: 1 } } : { data: [] } }] });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(applySel, [sel, isOrigin, tol]);

  return (
    <div ref={ref} dir="ltr" tabIndex={0} aria-label={label} className="h-full w-full rounded outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/60"
      onKeyDown={e => {
        // down = deeper (next record), up = shallower; the left / right arrows keep working
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); onStep(p, e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1); }
        else if (e.key === 'Escape') onClear(p);
      }} />
  );
}
