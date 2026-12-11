# KPI Dashboard - delivery report

Navigation: **KPI Dashboard** (`#/kpi`). Calculations: `src/lib/kpiDashboard.ts` (tests: `src/lib/kpiDashboard.test.ts`). Page: `src/pages/KpiDashboard.tsx`.

The KPIs are calculated only from the data stored for each well. Sections, formations, BHA runs, casing sizes and operations are read from that data. Nothing is predefined, and a figure the data cannot support is shown as **Insufficient Data** or **Data Not Available**.

## 1. Implemented KPIs

| KPI | Status |
|---|---|
| ROP per section | Implemented |
| ROP per formation | Implemented |
| Casing tripping speed per section (casing running, casing pulling, liner running and liner pulling are kept separate) | Implemented. Casing pulling: none found in the current reports |
| BHA tripping speed per BHA run (RIH / POOH kept separate) | Implemented |
| BOP N/U time | Implemented |
| BOP N/D time | Implemented. It exists only where the report classifies an entry as N/D |

The module has three analysis levels: all wells or any selection of wells (the Wells filter accepts several at once), an individual well (with its own sections, formations, BHA runs, casing and BOP entries), and section and formation analysis.

Every KPI card, chart bar and table row opens its traceability view. The view shows the formula, the value, the included records (times, depths, values and source cell), and the excluded records with the reason for each exclusion.

The **Export PDF / Excel** buttons export everything below, filtered by the current selection, together with the active filters, the methods and the units:
- KPI summary
- ROP per section and per formation
- casing tripping
- BHA tripping
- BOP N/U and N/D
- well-to-well comparison

## 2. Data sources

| Item | Source |
|---|---|
| Hole sections | The hole size stored with each drilling record and operation (the report's hole-section column, e.g. "Borehole Section"), numbered by the well's `hole_sections` table. A record without a hole size goes under "Section Not Available". |
| Formations | The `formation_name` stored with each drilling record (original spelling kept). |
| ROP | The drilling records (`drilling_records`): rotary and slide records, with footage (new hole made), duration and NPT hours. |
| Casing / liner tripping | Operations with type `CSG_RUN` / `LNR_RUN`; casing size from the linked casing string; section from the operation's recorded hole size. |
| BHA tripping | Operations with type `TRIP_IN` / `TRIP_OUT`; BHA run from the operation's stored link (`bha_run_id`). |
| Trip distance | The "from ... to ..." depths written in the operation's own report text ("from surface to ..." and "from ... to surface" mean depth 0). The stored hole depth of a trip entry does not change during the trip, so it cannot be used. |
| BOP N/U, N/D | Operations the report classifies as "Nipple up B.O.P" (`BOP_INST`) and "Nipple down B.O.P" (`BOP_REMOVE`). |

## 3. Formulas and units

- **ROP** = total drilled footage ÷ total on-bottom drilling time.
  - Only rotary and slide time counts, minus any NPT recorded on those records.
  - Minimum and maximum are the interval-average ROP of the individual report entries.
  - Instantaneous ROP is not used.
- **Tripping speed** = total tripped distance ÷ total duration of the tripping entries.
  - Distance = |end depth − start depth| as written in each entry.
  - Duration = the entry's recorded start-to-end time.
- **BOP N/U or N/D duration** = end time of the last entry − start time of the first entry of one event.
  - Consecutive entries of the same type less than 12 h apart form one event.
  - The net time (sum of the entries) is shown as well.
- **Aggregates** are always weighted:
  - all-wells ROP = Σ footage ÷ Σ time;
  - speeds = Σ distance ÷ Σ duration;
  - the BOP average is the mean over events (each event counts once).
  - It is never an average of per-well averages.
- **Units:** depth in ft or m (MD, following the app's unit switch); ROP and speeds in ft/h or m/h; durations in hours; times in Baghdad local time. TVD is not used.

## 4. KPIs limited by missing data (10 reports surveyed)

| Item | Finding |
|---|---|
| BOP N/D | Recorded in only 6 of 10 wells (none in XX-2, XX-5, XX-6, XX-9): those wells show **Insufficient Data**. BOP removal between sections is not classified as N/D in the reports, so it is not counted. |
| Casing pulling | No casing-pulling entry with stated depths exists, so it shows **Insufficient Data**. |
| Trip entries without both depths | 214 trip and casing entries state only the end depth ("RIH to 490 m") or no depth. They are excluded, with the reason shown. |
| Trip entries classified as NPT | 130 of them are excluded: their time is not tripping time. |
| Wells imported by column mapping or as sample data | These have no operations table, so there are no tripping or BOP KPIs for them. |

## 5. Data-quality problems found

1. **Trip direction contradicts the operation type.** About 14 entries are coded "trip in" while their depths go up. They are excluded, with the reason.
2. **Typing errors in depths.** One entry reads "... to 32,067 ft" in a 13,000 ft well. Any depth deeper than the well's deepest recorded depth is excluded and labelled as a probable typing error.
3. **Formation names differ in spelling.** Examples: "HARTHA" (17-1/2" section) and "Hartha" (12-1/4" section) in XX-1; "Zubair Upper Sand" (XX-1) and "Zubair Upper Sandstone" (XX-2). These are kept as recorded. Wells are compared on a formation only when the names match (ignoring letter case) or when you map them in Settings → Formation mapping.
4. **Trip entry durations include other work.** A trip entry's time also covers the other activities written in the same entry, such as laying down HWDP or making up the BHA. The speed is therefore an entry speed.
5. **Trips without a BHA link** (e.g. cement stingers or drill-pipe-only trips) are listed under "BHA Not Identified" and are not counted in the BHA card.

## 6. Decisions for your approval

1. **Liner runs are kept apart from casing runs.** They are shown as "Liner Running" and not counted in the "Average Casing Tripping Speed" card.
2. **"From surface" counts as depth 0** for trip distance.
3. **BOP grouping:** consecutive N/U (or N/D) entries less than 12 h apart are one event, even when the report's section label changes between them.
4. **ROP excludes drilling entries without new hole.** An entry with zero footage, such as drilling with no depth change reported, is excluded from both footage and time instead of lowering the ROP.
5. **Sections are compared across wells only on the exact recorded hole size.**
6. **Light mode:** the app currently has only its dark theme, so the KPI Dashboard follows it. Light mode would be a separate, app-wide change.
