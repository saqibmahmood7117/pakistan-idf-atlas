"use client";

import {useId, useMemo, useRef, useState} from "react";
import {annualRainfallSummary} from "../../lib/annual-rainfall";
import type {OnlineGeometry, PrecipitationPlotRecord} from "../../lib/online-precipitation";
import {mmHrToInchHr} from "../../lib/rainfall-units";
import {precipitationColor, type SpatialRainSnapshot} from "../../lib/spatial-precipitation";
import {PrecipitationGridLayer, projectPrecipitationPolygon} from "./precipitation-polygon-layer";

type MapView = "" | "annual" | "grid";
const EMPTY_CELLS: SpatialRainSnapshot["cells"] = [];

export default function SpatialPrecipitationMap({
  district, geometry, records, source, basis, fetchGrid, boundaryCode, boundaryVersion,
  boundarySource, calendar = "standard", hourlyIntervalEnding = false, annualSummary,
}: {
  district: string;
  geometry?: OnlineGeometry;
  records: PrecipitationPlotRecord[];
  source: string;
  basis: string;
  calendar?: string;
  hourlyIntervalEnding?: boolean;
  annualSummary?: ReturnType<typeof annualRainfallSummary>;
  boundaryCode?: string;
  boundaryVersion?: string;
  boundarySource?: string;
  fetchGrid?: (timestamp: string) => Promise<SpatialRainSnapshot>;
}) {
  const [index, setIndex] = useState(0);
  const [selectedView, setSelectedView] = useState<MapView>("");
  const [result, setResult] = useState<SpatialRainSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const clip = useId().replaceAll(":", "");
  const svgRef = useRef<SVGSVGElement>(null);

  const series = useMemo(
    () => records.filter(row => Number.isFinite(row.precipitationMm) && row.precipitationMm >= 0),
    [records],
  );
  const annual = useMemo(
    () => annualSummary ?? annualRainfallSummary(series, {calendar, hourlyIntervalEnding}),
    [series, calendar, hourlyIntervalEnding, annualSummary],
  );
  const canShowAnnualMap = annual.meanMm !== null;
  const view = selectedView === "annual" && canShowAnnualMap ? "annual" : selectedView === "grid" && fetchGrid ? "grid" : "";
  const row = series[Math.min(index, series.length - 1)];
  const stamp = row?.timestamp ?? "";
  const active = result?.timestamp === stamp ? result : null;
  const cells = view === "grid" ? active?.cells ?? EMPTY_CELLS : EMPTY_CELLS;
  const maximum = view === "annual"
    ? annual.meanMm ?? 0
    : cells.reduce((max, cell) => Math.max(max, cell.precipitationMm ?? 0), 0);
  const map = useMemo(
    () => view && geometry ? projectPrecipitationPolygon(geometry, cells) : null,
    [view, geometry, cells],
  );
  const selectedCell = hover === null ? null : cells[hover];
  const annualUnits = view === "annual" ? "mm/year" : "mm";

  function selectInterval(next: number, missingMessage = "") {
    if (next < 0) {
      setMessage(missingMessage);
      return;
    }
    setIndex(next);
    setHover(null);
    setMessage("");
  }

  async function retrieve() {
    if (!fetchGrid || !stamp) return;
    setBusy(true);
    setMessage("Retrieving raw spatial values for the selected interval…");
    try {
      const snapshot = await fetchGrid(stamp);
      if (snapshot.timestamp !== stamp) throw Error("Spatial response timestamp does not match the request.");
      setResult(snapshot);
      setMessage("Raw source values retrieved for " + snapshot.timestamp + ".");
      setHover(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Spatial retrieval failed.");
    } finally {
      setBusy(false);
    }
  }

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function annualCsv() {
    const values = annual.years.map(value => ({
      district, source, basis, boundaryCode, boundaryVersion, boundarySource,
      periodStart: annual.start, periodEnd: annual.end, calendar: annual.calendar,
      periodTotalRetrievedMm: annual.totalMm, meanAnnualMm: annual.meanMm,
      meanAnnualInches: annual.meanMm === null ? null : mmHrToInchHr(annual.meanMm),
      meanBasis: "Arithmetic mean of complete calendar-year totals. Partial totals use the available depths.",
      ...value,
      totalInches: value.totalMm === null ? null : mmHrToInchHr(value.totalMm),
    }));
    saveCsv(values, district + "-annual-rainfall-summary.csv");
  }

  function gridCsv() {
    if (!active || !cells.length) return;
    const values = cells.map(cell => ({
      boundaryCode, boundaryVersion, boundarySource, timestamp: stamp, district,
      source: active.source, sourceUrl: active.sourceUrl, retrievedAt: active.retrievedAt,
      spatialMethod: active.note, basis: "Raw source sample",
      ...cell,
      precipitationInches: cell.precipitationMm === null ? null : mmHrToInchHr(cell.precipitationMm),
    }));
    saveCsv(values, district + "-" + stamp.replaceAll(":", "-") + "-grid-precipitation.csv");
  }

  function saveCsv(values: Record<string, unknown>[], name: string) {
    const headers = [...new Set(values.flatMap(value => Object.keys(value)))];
    const quote = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
    const csv = [headers.map(quote).join(","), ...values.map(value => headers.map(key => quote(value[key])).join(","))].join("\n");
    save(new Blob([csv], {type: "text/csv"}), name);
  }

  function downloadMap() {
    if (!svgRef.current) return;
    const period = view === "annual"
      ? annual.start.slice(0, 4) + "-" + annual.end.slice(0, 4)
      : stamp.replaceAll(":", "-");
    save(new Blob([new XMLSerializer().serializeToString(svgRef.current)], {type: "image/svg+xml"}),
      [district, period, view, "rainfall-map.svg"].join("-"));
  }

  if (!geometry || !row) return null;

  return <section className="district-spatial-rainfall"
    style={{marginTop: 20, padding: 16, border: "1px solid #bfd5d8", borderRadius: 12}}
    aria-label="Retrieved district rainfall summary">
    <h3>District rainfall summary</h3>
    <p><strong>{district}</strong> · {source}. {basis}</p>
    <div className="annual-rainfall-summary" style={{padding: 12, background: "#edf7f8", borderRadius: 8, marginBottom: 12}}>
      <h4>Average annual rainfall · {annual.excludedYears.length ? "complete years within retrieved period" : "full retrieved period"}</h4>
      <strong data-testid="average-annual-rainfall">{annual.meanMm === null
        ? "Not estimable from complete years"
        : annual.meanMm.toFixed(2) + " mm/year / " + mmHrToInchHr(annual.meanMm).toFixed(3) + " inches/year"}</strong>
      <p>Retrieved period {annual.start} to {annual.end} UTC. Total retrieved rainfall is {annual.totalMm.toFixed(2)} mm
        ({mmHrToInchHr(annual.totalMm).toFixed(3)} inches). {annual.completeYears.length
          ? "The mean uses " + annual.completeYears.length + " complete calendar years."
          : "An annual mean requires a complete calendar year."}</p>
      <p>{annual.excludedYears.length
        ? "The annual mean omits incomplete years (" + annual.excludedYears.join(", ") + "). The retrieved total includes available records from these years."
        : "All represented source-calendar years are complete."} Calendar {annual.calendar}.
        {annual.hourlyIntervalEnding && " Preceding-hour timestamps use their interval start to assign calendar years. The final year may require the following 1 January record."}
        {" "}{annual.error}</p>
      <button onClick={annualCsv}>Download annual totals and coverage CSV</button>
      <details><summary>Annual totals and completeness</summary>
        <table>
          <thead><tr><th>Year</th><th>Rainfall (mm)</th><th>Rainfall (inches)</th><th>Coverage</th><th>Used in mean</th></tr></thead>
          <tbody>{annual.years.map(value => <tr key={value.year}>
            <td>{value.year}</td>
            <td>{value.totalMm === null ? "No data" : value.totalMm.toFixed(2)}</td>
            <td>{value.totalMm === null ? "No data" : mmHrToInchHr(value.totalMm).toFixed(3)}</td>
            <td>{(100 * value.coverage).toFixed(2)}%</td><td>{value.complete ? "Yes" : "No · incomplete"}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </div>

    {(canShowAnnualMap || fetchGrid) && <div className="formgrid">
      <label>Map display
        <select aria-label="Precipitation map display" value={view} onChange={event => {
          setSelectedView(event.target.value as MapView);
          setHover(null);
          setMessage("");
        }}>
          <option value="">No map selected</option>
          {canShowAnnualMap && <option value="annual">Average annual rainfall · {annual.excludedYears.length ? "complete years only" : "full period"}</option>}
          {fetchGrid && <option value="grid">Raw source grid / sampling locations</option>}
        </select>
      </label>
    </div>}

    {view === "grid" && <>
      <div className="formgrid">
        <label>Map date (UTC)
          <input aria-label="Precipitation map date" type="date" min={series[0].timestamp.slice(0, 10)}
            max={series[series.length - 1].timestamp.slice(0, 10)} value={stamp.slice(0, 10)}
            onChange={event => selectInterval(
              series.findIndex(value => value.timestamp.slice(0, 10) === event.target.value),
              "Choose a date with a retrieved rainfall value.",
            )} />
        </label>
        {stamp.includes("T") && <label>Hour (UTC)
          <input aria-label="Precipitation map hour" type="time" step="3600" value={stamp.slice(11, 16)}
            onChange={event => selectInterval(
              series.findIndex(value => value.timestamp === stamp.slice(0, 10) + "T" + event.target.value),
              "Choose an hour with a retrieved rainfall value.",
            )} />
        </label>}
      </div>
      <label style={{display: "block", marginTop: 12}}>Retrieved interval <strong>{stamp} UTC</strong>
        <input aria-label="Retrieved precipitation time slider" type="range" min="0" max={series.length - 1}
          step="1" value={Math.min(index, series.length - 1)} style={{width: "100%"}}
          onChange={event => selectInterval(Number(event.target.value))} />
      </label>
      <button onClick={retrieve} disabled={busy}>{busy ? "Retrieving raw spatial values…" : "Retrieve raw spatial values for this interval"}</button>
      <p className="tc-caution">This map uses raw source samples. District bias correction applies to the aggregated rainfall series.</p>
      {message && <p role="status">{message}</p>}
    </>}

    {map && <>
      <div style={{overflowX: "auto"}}>
        <svg ref={svgRef} viewBox="0 0 660 390" role="group"
          aria-label={district + (view === "annual" ? " average annual rainfall map" : " raw source map for " + stamp)}
          style={{width: "100%", minWidth: 540, background: "white", fontFamily: "Arial,sans-serif"}}>
          <desc>{source}. {view === "annual" ? basis : "Raw source samples"}.
            Boundary {boundaryCode}, {boundaryVersion}. {view === "annual"
              ? "Average annual rainfall in mm/year across complete calendar years."
              : "Precipitation depth in mm per interval. " + (active?.note ?? "")}</desc>
          <defs><clipPath id={clip}><path d={map.path} fillRule="evenodd" clipRule="evenodd" /></clipPath></defs>
          <rect width="660" height="390" fill="white" />
          <text x="20" y="25" fontSize="14" fontWeight="bold" fill="#173b5c">
            {district} · {view === "annual" ? "Average annual rainfall" : "Raw source samples"}
          </text>
          <text x="20" y="47" fontSize="12" fill="#526c76">
            {view === "annual"
              ? annual.start.slice(0, 4) + "–" + annual.end.slice(0, 4) + " · " + annual.completeYears.length + " complete years · mm/year"
              : stamp + " UTC · precipitation depth (mm)"}
          </text>
          <path d={map.path} fill={view === "annual" ? precipitationColor(annual.meanMm, maximum) : "#f0f4f5"}
            stroke="#173b5c" strokeWidth="1.7" fillRule="evenodd">
            <title>{district + " · " + (view === "annual" ? annual.meanMm?.toFixed(2) + " mm/year average annual rainfall" : "District boundary")}</title>
          </path>
          <PrecipitationGridLayer map={map} clip={clip} cells={cells} maximum={maximum} selected={hover} onSelect={setHover} />
          {view === "grid" && !active && <text x="20" y="343" fill="#526c76" fontSize="11">Use the retrieval button to load raw values for this interval.</text>}
          <path d={map.path} fill="none" stroke="#173b5c" strokeWidth="1.5" />
          {Array.from({length: 10}, (_, i) => <rect key={i} x={20 + i * 40} y="358" width="40" height="12" fill={precipitationColor(maximum * i / 9, maximum)} />)}
          <text x="20" y="386" fontSize="10">0 {annualUnits}</text>
          <text x="430" y="369" fontSize="11" fill="#173b5c">{maximum.toFixed(3)} {annualUnits} · {view === "annual" ? "period mean" : "snapshot scale"}</text>
        </svg>
      </div>
      {view === "annual" && <p className="report-note">The polygon represents mean annual rainfall across {annual.completeYears.length} complete source-calendar years.</p>}
      {view === "grid" && active && <>
        <p>{active.note} Retrieved {active.retrievedAt}.</p>
        <p aria-live="polite">{selectedCell
          ? "Source location " + selectedCell.latitude.toFixed(5) + ", " + selectedCell.longitude.toFixed(5) + " · " +
            (selectedCell.precipitationMm === null ? "No data" : selectedCell.precipitationMm.toFixed(4) + " mm / " + mmHrToInchHr(selectedCell.precipitationMm).toFixed(4) + " inches")
          : "Hover or select a source location to inspect its value."}</p>
      </>}
      <div className="report-actions">
        {view === "grid" && <button onClick={gridCsv} disabled={!active}>Download displayed precipitation CSV</button>}
        <button disabled={view === "grid" && !active} onClick={downloadMap}>Download spatial map SVG</button>
      </div>
    </>}
  </section>;
}
