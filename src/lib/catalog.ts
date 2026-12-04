// Platform catalog (PDF): every module of the web application and how every parameter is obtained, estimated or
// calculated, followed by a snapshot of the wells currently in the database. Generated in the browser with jsPDF.
// The text follows the implementation (src/lib/*, src/import/*); keep it in step when a calculation changes.
import { ACTIVITIES } from './types';
import { OP_CATEGORIES, OP_TYPES } from './operations';
import { DEFAULT_ALERT_CONFIG } from './matching';
import { fmtDateTime, zoneLabel } from './time';
import type { WellSummary } from './kpi';

type Block =
  | { h2: string } | { p: string } | { bullets: string[] } | { note: string }
  | { table: { columns: string[]; rows: (string | number | null)[][]; widths?: number[] } };
interface Section { title: string; blocks: Block[] }

const W = DEFAULT_ALERT_CONFIG.weights;

/** The catalog text. `wells` = the wells in the database when the PDF is generated. */
export function catalogSections(wells: WellSummary[], depthUnit: 'ft' | 'm'): Section[] {
  const du = depthUnit, ru = depthUnit === 'm' ? 'm/h' : 'ft/h';
  const d = (ft: number | null) => (ft == null ? '-' : Math.round(depthUnit === 'm' ? ft / 3.280839895 : ft).toLocaleString('en-US'));
  return [
    {
      title: '1. The platform', blocks: [
        { p: 'The Digital Dashboard for Drilling Operations Performance Insights & Wells Time Estimation turns daily drilling reports into a searchable drilling database. Drilling can be replayed day by day, previous wells warn the engineer before historically problematic depths and formations, and drilling time is estimated from offset-well performance.' },
        { h2: 'How data flows' },
        { bullets: [
          'Excel / CSV drilling reports are read on the Add New Well page (automatic report reader or manual column mapping).',
          'The reader produces drilling records, operations, BHA runs, tools, casing strings, cementing jobs, hole sections, problems and the values written inside report cells.',
          'Everything is stored in a PostgreSQL database: embedded in the browser (PGlite, local mode) or hosted (Supabase, shared mode).',
          'Every page calculates its figures from the stored records. Original report values are kept unchanged; derived values are recalculated.',
        ] },
        { h2: 'General rules' },
        { bullets: [
          'Nothing is invented: when the data cannot support a figure, the page shows "Insufficient Data", "Not available" or "Data Not Available".',
          'Values are traceable: most figures open their source records, report cell and calculation.',
          'Measured values (written in the report) are distinguished from calculated or inferred values (e.g. a range midpoint, depth spread across a report entry).',
          `Times: reports are read in rig local time; the database stores UTC; every page shows local time (${zoneLabel()}).`,
          `Units: stored in canonical units (ft, ft/h, klb, ft-lb, psi, gpm, ppg, in, h). Depth and ROP can be shown in ft or m with the ft / m switch (this catalog: ${du}).`,
        ] },
      ],
    },
    {
      title: '2. Modules of the web application', blocks: [
        { h2: 'Home / Overview' },
        { p: 'Portfolio summary: total wells, active drilling wells, completed wells, average ROP (total footage / total on-bottom hours of all wells), average drilling time of completed wells, recorded drilling problems and the best performing well; charts of drilling performance over time (daily ROP per drilling day), ROP and drilling duration per well, problem frequency by category and NPT; and the wells currently being monitored. This catalog is downloaded from here.' },
        { h2: 'Add New Well' },
        { bullets: [
          'Well information: name, ID, field, location, well type, status, spud and planned completion dates, target depth, hole size, depth unit.',
          'Automatic reading: every worksheet, table, label and paragraph of the report is read; columns are recognised by their headers and units; operations are classified; problems, NPT, BHA, tools, casing and cementing are extracted. The extraction report shows what was found, its source cell and confidence, and what needs the engineer\'s input.',
          'Manual mapping: the engineer maps each column to a drilling field and unit.',
          'Validation: missing or invalid values, duplicate rows and depth inconsistencies are reported; the same file cannot be imported twice.',
          'Problems found in a report are always saved as "suspected" until an engineer confirms them.',
        ] },
        { h2: 'Drilling Simulation' },
        { bullets: [
          'Replays a well record by record (play, pause, speed, previous / next day, go to depth, timeline slider) in Baghdad local time.',
          'Hole-section filter: jumps to the recorded start of a section (first report operation of that section, or the first record carrying that hole size).',
          'Current well - actual recorded problems (red): problems recorded in this well up to the replay time, with acknowledge / review / comments.',
          'Historical offset wells - previous problem warnings (amber): problems of other wells ahead of the bit or in the formation being drilled; a passed problem leaves the list.',
          'Wellbore schematic, current hole section, offset performance, well events, rig state, operations timeline, current operation, time traces (depth, ROP, WOB, RPM, torque, SPP, flow, differential pressure), parameter tiles, tools & BHA, casing & cementing, run performance.',
        ] },
        { h2: 'Historical Wells' },
        { p: 'List of all wells with their KPIs, and for each well: well information, drilling timeline, daily performance (daily time breakdown and parameters), formation intervals, problems / NPT / corrective actions, drilling parameter charts, lessons learned, operations / tools / hole sections, and the values read inside report cells. Exports to PDF and Excel.' },
        { h2: 'Problems & Lessons Learned' },
        { p: 'Problem register (category, classification suspected / confirmed / dismissed, severity, time, depth, formation, NPT, description, corrective actions, attachments), anomaly scan of the drilling parameters (candidates for the engineer to accept or ignore) and lessons learned.' },
        { h2: 'Well Comparison' },
        { p: 'Depth logs per drilling parameter (value across the top, MD down) for several wells, each scrolling through the depth on its own; point selection synchronised across parameters (all / independent / custom); a point analysis panel comparing every well at the selected depth or time, changes before and after it, recorded events, other wells\' problems and an interpretation classed as confirmed / data-supported / possible.' },
        { h2: 'KPI Dashboard' },
        { p: 'ROP per hole section and per formation, casing and BHA tripping speed, BOP nipple-up and nipple-down time, for all wells, one well, or one section / formation; every figure opens its formula, included records and excluded records; exports to PDF and Excel.' },
        { h2: 'Drilling Time Estimation' },
        { p: 'Estimates the drilling time of a planned well (its hole sections and depths) from comparable offset sections: optimistic, most likely and pessimistic time per section and in total, expected completion dates, a time breakdown, the offset wells used and a confidence level.' },
        { h2: 'Analytics & Reports' },
        { p: 'Daily Drilling Report (DDR), Well Performance, NPT, Drilling Problems, Offset Well Analysis, Formation Risk Analysis, ROP Performance and Drilling Time Estimation reports, on screen and as PDF / Excel.' },
        { h2: 'Settings & Data Management' },
        { p: 'Language (English / Arabic) and depth unit; alert thresholds and similarity weights; formation mapping (equivalent formation names across wells); users and roles (Administrator, Engineer, Viewer); data management (sample dataset, backup export); integrations.' },
      ],
    },
    {
      title: '3. Parameter catalog - where every value comes from', blocks: [
        { p: 'For each drilling parameter: its unit, how it is obtained from the report or calculated, and whether it is measured (written in the report) or calculated / inferred.' },
        { table: { columns: ['Parameter', 'Unit (stored)', 'How it is obtained / estimated', 'Type'], widths: [92, 62, 300, 70], rows: [
          ['Date and time', 'UTC instant', 'Report date + start / end time of each operation (or the time-series column), read in rig local time and converted to UTC once.', 'Measured'],
          ['Hole depth (MD)', 'ft', 'Depth columns of the report (hole depth / MD / interval end); while drilling inside one report entry the depth is spread linearly over the entry time. Running maximum = effective hole depth.', 'Measured / spread'],
          ['Bit depth', 'ft', 'Equal to hole depth while drilling; while tripping, spread along the "from ... to ..." interval written in the entry; otherwise not recorded.', 'Measured / inferred'],
          ['TVD', 'ft', 'TVD column when reported; otherwise from the directional survey by minimum curvature (marked "from survey").', 'Measured / calculated'],
          ['Footage', 'ft', 'New hole made by a record = increase of the hole depth over the previous record.', 'Calculated'],
          ['ROP of a record', 'ft/h', 'Average ROP written in the entry; otherwise footage of the entry / entry duration. Instantaneous ROP is kept separately and never mixed in.', 'Measured / calculated'],
          ['WOB', 'klb (shown in t on Daily performance)', 'Value written in the report; a range (e.g. "1-5 Ton") is recorded as its midpoint and marked inferred. 1 t = 2.20462 klb.', 'Measured / midpoint'],
          ['RPM, torque, SPP, flow, diff. pressure', 'rpm, ft-lb, psi, gpm, psi', 'Values written in the entry (in its own context: a reaming flow is not a drilling flow); ranges -> midpoint; units converted from the report unit.', 'Measured / midpoint'],
          ['Mud weight', 'ppg', 'Value written in the entry; otherwise the last stated value carried forward within the same hole section (marked as carried).', 'Measured / carried'],
          ['Hook load', 'klb', 'Value written in the entry.', 'Measured'],
          ['Formation', 'name', 'Formation stated in the entry, otherwise the formation whose reported top lies above the current depth; original spelling kept.', 'Measured / from tops'],
          ['Hole size', 'in', 'Hole-section column of the report (or per-record hole size); falls back to the well\'s hole size only where stated.', 'Measured'],
          ['BHA run', 'run no.', 'BHA number / run of the report; operations are linked to the run in the hole.', 'Measured'],
          ['Rig state (activity)', 'code', 'From the report\'s operation / task code, otherwise from the operation text (see section 4).', 'Classified'],
          ['NPT hours', 'h', 'Counted when the report marks the entry as NPT, when it lies inside an event of the report\'s NPT table, or when the text explicitly says NPT / downtime; "possible NPT" entries count only after the engineer accepts them.', 'Measured / accepted'],
          ['Problems', 'event', 'Recognised in the operation text (stuck pipe, losses, tight hole, ...) and saved as "suspected"; negated statements are ignored.', 'Suspected'],
        ] } },
        { h2: 'Rig-state (activity) codes' },
        { table: { columns: ['Code', 'Name', 'Productive'], widths: [60, 200, 80], rows: ACTIVITIES.map(a => [a.code, a.name, a.is_productive ? 'yes' : 'no']) } },
        { note: `Operations are classified into ${OP_TYPES.length} types in ${OP_CATEGORIES.length} categories (${OP_CATEGORIES.join(', ')}). An operation the report does not name clearly is "Not specified in report" and can be corrected by an engineer.` },
      ],
    },
    {
      title: '4. How every figure is calculated', blocks: [
        { h2: 'Record duration and daily time breakdown' },
        { bullets: [
          'Duration of a record = time to the next record, capped at 4 x the usual record spacing so a data gap is not counted as working time.',
          'Report day = calendar day 00:00-24:00 Baghdad time.',
          'Each record\'s duration is split exclusively: NPT first, the rest to Drilling (rotary / slide), Connection, Circulating, Tripping or Other (reaming, casing, cementing, logging, BOP and everything else). When a daily-summary report gives hour columns, those are used instead.',
          'Drilling + Connection + Circulating + Tripping + Other + NPT = the day\'s recorded time.',
        ] },
        { h2: 'Well and daily KPIs' },
        { table: { columns: ['Figure', 'Formula', 'Unit'], widths: [130, 330, 64], rows: [
          ['Average ROP (well, day, section)', 'drilled footage / on-bottom drilling hours (weighted, never an average of averages)', ru],
          ['Total drilling days', 'total recorded hours / 24', 'days'],
          ['Total NPT and %', 'sum of NPT hours; % of total recorded time', 'h, %'],
          ['Daily WOB, RPM, torque, SPP, flow', 'mean of the on-bottom records of the day', 'as stored'],
          ['Formation intervals', 'contiguous records with the same formation; top = first, bottom = last hole depth', du],
          ['BHA run performance', 'footage, hours, ROP and parameter min / avg / max of the records of the run up to the replay time', '-'],
        ] } },
        { h2: 'Anomaly scan (Problems page)' },
        { p: 'Each on-bottom record is compared with the median of the previous 36 on-bottom records of the same hole size (at least 12 needed). A rule fires only when it holds for several consecutive records; the result is a candidate, never a confirmed problem.' },
        { table: { columns: ['Rule', 'Condition', 'Consecutive records'], widths: [170, 270, 84], rows: [
          ['Sustained low ROP', 'ROP < 40 % of the trailing median', 6],
          ['High torque', 'torque > 130 % of the trailing median', 3],
          ['SPP increase at steady flow', 'SPP > 115 % with flow within +/-8 %', 3],
          ['SPP drop at steady flow', 'SPP < 80 % with flow within +/-8 %', 3],
        ] } },
        { h2: 'Historical offset warnings (simulation)' },
        { bullets: [
          `Depth warning windows ahead of the bit: early ${DEFAULT_ALERT_CONFIG.earlyFt} ft, medium ${DEFAULT_ALERT_CONFIG.mediumFt} ft, critical ${DEFAULT_ALERT_CONFIG.criticalFt} ft (configurable). MD is compared with MD, TVD with TVD only when both wells have it.`,
          'Formation warning: the problem\'s formation is being drilled now, or is expected within the early window (equivalent names via formation mapping).',
          'A problem leaves the active list once passed; in the formation being drilled the two wells are aligned on the formation top before deciding.',
          'Listed closest first (depth distance); ties by proximity level, then similarity.',
          `Similarity (used for ranking only): weighted score of formation ${W.formation}, depth ${W.depth}, hole size ${W.holeSize}, well type ${W.wellType}, activity ${W.activity}, BHA ${W.bha}, mud weight ${W.mud}, drilling parameters ${W.params}; components without data are left out.`,
          'Colours: critical proximity, orange = several problems of the same category, yellow = single nearby problem. Red is reserved for problems actually recorded in the current well.',
        ] },
        { h2: 'Current-well problems (simulation)' },
        { p: 'A problem recorded in the current well appears at its recorded time and stays "active" until the end of its report entry or its NPT duration (at least 1 h); then it is listed as earlier. The drilling parameters shown are those of the record at that time.' },
        { h2: 'Well Comparison' },
        { bullets: [
          'Wells are matched by depth (or time), never by array position: nearest actual record within a tolerance of 3 x the record spacing (at least 1 ft or 1 min).',
          'A change before / after a point counts when it exceeds +/-10 %; below +/-5 % the parameter is "stable". Only events inside the analysis window are used as evidence.',
        ] },
        { h2: 'KPI Dashboard' },
        { table: { columns: ['KPI', 'Formula and source', 'Unit'], widths: [118, 342, 64], rows: [
          ['ROP per section / formation', 'drilled footage / on-bottom time of the drilling entries of that recorded hole size / formation; min-max = entry interval ROP', ru],
          ['Casing / liner tripping speed', 'sum of tripped distance / sum of duration of casing (liner) running entries; distance = "from ... to ..." depths written in each entry', ru],
          ['BHA tripping speed', 'same, for RIH / POOH entries linked to an identified BHA run; runs are never merged', ru],
          ['BOP N/U and N/D time', 'end of the last - start of the first "Nipple up / down B.O.P" entry of one event (entries < 12 h apart)', 'h'],
        ] } },
        { h2: 'Drilling Time Estimation - what the estimate depends on' },
        { bullets: [
          'Inputs: the planned hole sections (hole size, top and bottom depth), well type, spud date, the offset wells chosen, and the weighting (equal, or similarity: hole-size match x depth overlap x well type).',
          'Comparable offset sections: hole size within +/-1.5 in of the planned hole size.',
          'Drilling time = planned footage / offset on-bottom ROP; connection and circulation time scale with footage; tripping time scales with the section bottom depth; other operations (casing, cementing, logging, reaming) are a flat time per section; NPT = offset NPT / productive time applied to the planned productive time.',
          'Most likely = weighted average over the comparable offsets; optimistic / pessimistic = best / worst offset result (P10 / P90 with five or more comparable sections).',
          'Confidence: High (>= 5 offset wells, >= 5 comparable sections each, spread < 35 %), Medium (>= 3, >= 3, spread < 60 %), otherwise Low; Insufficient data when no comparable section exists.',
          'Completion dates = spud date + total days of each scenario. The estimate is statistical, not a prediction: geology, bit, BHA, mud and rig differences are only those contained in the offsets.',
        ] },
        { h2: 'Problem categories' },
        { p: 'Differential Sticking, Mechanical Sticking, Lost Circulation, Mud Losses, Wellbore Instability, Tight Hole, Pack-Off, Hole Cleaning Problems, Pipe Failure, BHA Failure, Excessive Torque and Drag, Formation Damage, Unexpected Pressure, Slow Drilling / Low ROP, Drilling Vibrations / Shocks, Bit / BHA Balling, Other Problems.' },
      ],
    },
    {
      title: '5. Data in this database', blocks: wells.length ? [
        { p: `Snapshot generated ${fmtDateTime(Date.now())} (Baghdad): ${wells.length} well(s). Figures are calculated from the stored records as described above.` },
        { table: { columns: ['Well', 'Field', 'Type', 'Status', `Final depth (${du})`, 'Days', `Avg ROP (${ru})`, 'NPT (h)', 'Problems', 'Last record'], widths: [70, 60, 56, 52, 56, 34, 50, 44, 46, 56], rows: wells.map(s => [
          s.well.name + (s.well.is_demo ? ' (sample)' : ''), s.well.field ?? '-', s.well.well_type ?? '-', s.well.status, d(s.finalDepth),
          s.days ? Math.round(s.days * 10) / 10 : '-', s.avgRop == null ? '-' : Math.round((depthUnit === 'm' ? s.avgRop / 3.280839895 : s.avgRop) * 10) / 10,
          Math.round(s.nptHours * 10) / 10, s.problems, s.lastDate ?? '-',
        ]) } },
      ] : [{ p: 'No well is stored in this database yet.' }],
    },
  ];
}

/** Characters outside the PDF's built-in (Latin-1) fonts are replaced with plain equivalents. */
const latin = (s: string) => s.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/→/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/Σ/g, 'sum ').replace(/[^\x00-\xff]/g, '?');

/** Builds the catalog document (jsPDF); `exportCatalogPdf` saves it. */
export async function buildCatalogPdf(wells: WellSummary[], depthUnit: 'ft' | 'm') {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const sections = catalogSections(wells, depthUnit);
  const TITLE = 'Digital Dashboard for Drilling Operations Performance Insights & Wells Time Estimation';

  // rendered twice: the first pass finds the page of each section for the table of contents
  const render = (toc: number[] | null) => {
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const PW = pdf.internal.pageSize.getWidth(), PH = pdf.internal.pageSize.getHeight(), M = 48, CW = PW - 2 * M;
    let y = M;
    const need = (h: number) => { if (y + h > PH - M) { pdf.addPage(); y = M; } };
    // cover
    pdf.setFillColor(11, 24, 38); pdf.rect(0, 0, PW, 300, 'F');
    pdf.setTextColor(103, 232, 249); pdf.setFontSize(11); pdf.text('DRILLING INTELLIGENCE', M, 90);
    pdf.setTextColor(255); pdf.setFontSize(26); pdf.text('Platform Catalog', M, 130);
    pdf.setFontSize(12); pdf.text(pdf.splitTextToSize(TITLE, CW), M, 160);
    pdf.setTextColor(180, 200, 220); pdf.setFontSize(10);
    pdf.text(latin(`Modules, parameters and calculation methods - generated ${fmtDateTime(Date.now())} (${zoneLabel()})`), M, 215);
    pdf.text(latin(`Depth unit in this catalog: ${depthUnit}. Wells in the database: ${wells.length}.`), M, 232);
    pdf.setTextColor(30); pdf.setFontSize(14); pdf.text('Contents', M, 350);
    pdf.setFontSize(11);
    sections.forEach((s, i) => { pdf.text(latin(s.title), M, 378 + i * 20); if (toc) pdf.text(String(toc[i]), PW - M, 378 + i * 20, { align: 'right' }); });
    pdf.setFontSize(9); pdf.setTextColor(110);
    pdf.text(pdf.splitTextToSize('All figures in the platform are calculated from the stored drilling records; when the data cannot support a figure it is shown as Insufficient Data. This catalog describes how each one is obtained.', CW), M, PH - 90);

    const pages: number[] = [];
    for (const s of sections) {
      pdf.addPage(); y = M; pages.push(pdf.getNumberOfPages());
      pdf.setFillColor(14, 116, 144); pdf.rect(M, y - 14, 4, 20, 'F');
      pdf.setTextColor(15, 23, 42); pdf.setFontSize(16); pdf.text(latin(s.title), M + 12, y + 1); y += 26;
      for (const b of s.blocks) {
        if ('h2' in b) { need(34); y += 6; pdf.setFontSize(12); pdf.setTextColor(14, 116, 144); pdf.text(latin(b.h2), M, y); y += 16; }
        else if ('p' in b || 'note' in b) {
          const txt = 'p' in b ? b.p : b.note;
          pdf.setFontSize('note' in b ? 9 : 10); pdf.setTextColor('note' in b ? 90 : 40);
          const lines = pdf.splitTextToSize(latin(txt), CW) as string[];
          for (const l of lines) { need(14); pdf.text(l, M, y); y += 13.5; }
          y += 6;
        } else if ('bullets' in b) {
          pdf.setFontSize(10); pdf.setTextColor(40);
          for (const it of b.bullets) {
            const lines = pdf.splitTextToSize(latin(it), CW - 14) as string[];
            need(14); pdf.text('-', M + 2, y);
            for (const l of lines) { need(14); pdf.text(l, M + 14, y); y += 13.5; }
            y += 2;
          }
          y += 6;
        } else if ('table' in b) {
          need(40);
          autoTable(pdf, {
            startY: y, margin: { left: M, right: M },
            head: [b.table.columns.map(latin)], body: b.table.rows.map(r => r.map(c => latin(c == null ? '-' : String(c)))),
            styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak', valign: 'top' }, headStyles: { fillColor: [14, 38, 60], textColor: 255 },
            alternateRowStyles: { fillColor: [244, 247, 250] },
            // the given widths are proportions: scaled to the printable width so a table never runs off the page
            columnStyles: Object.fromEntries((b.table.widths ?? []).map((w, i, ws) => [i, { cellWidth: (w * CW) / ws.reduce((a, x) => a + x, 0) }])),
          });
          y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
        }
      }
    }
    // page numbers and running footer
    const n = pdf.getNumberOfPages();
    for (let i = 2; i <= n; i++) {
      pdf.setPage(i); pdf.setFontSize(8); pdf.setTextColor(130);
      pdf.text('Platform Catalog - Drilling Operations Dashboard', M, PH - 24);
      pdf.text(`${i} / ${n}`, PW - M, PH - 24, { align: 'right' });
    }
    return { pdf, pages };
  };
  const first = render(null);
  return render(first.pages).pdf;
}

export async function exportCatalogPdf(wells: WellSummary[], depthUnit: 'ft' | 'm') {
  (await buildCatalogPdf(wells, depthUnit)).save('Drilling_Dashboard_Platform_Catalog.pdf');
}
