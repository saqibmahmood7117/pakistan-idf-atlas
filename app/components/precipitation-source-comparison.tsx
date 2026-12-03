"use client";

import { useEffect, useRef, useState } from "react";
import ShapImportancePlot from "./shap-importance-plot";
import ShapBeeswarmPlot from "./shap-beeswarm-plot";
import { SOURCE_META } from "../../lib/idf-data";
import { annualMaxima, type DailyRecord } from "../../lib/observed-idf";
import { LIVE_SOURCE_CONFIG, onlineSourceLastDate } from "../../lib/online-precipitation";
import {
  comparePrecipitationSources, rankPrecipitationSources, SOURCE_RANKING_METRICS,
  type ComparableSource, type PrecipitationComparison, type RankingMetric,
} from "../../lib/precipitation-source-comparison";

const SOURCES: ComparableSource[] = ["era5", "merra2", "persiannCdr", "cpcUnified", "power", "chirps", "ifs", "imerg", "imergEarly"];
const DEFAULT_SOURCES: ComparableSource[] = ["era5", "chirps", "imerg"];
const amount = (value: number | null) => value === null ? "—" : value.toFixed(2);

type PointRequest = { latitude: number; longitude: number; start: string; end: string };
type UploadedSource = { fileName: string; records: DailyRecord[]; cell?: { latitude: number; longitude: number } };

export default function PrecipitationSourceComparison({
  gauge, gaugeName, gaugeFileName, stationLatitude, stationLongitude, disabled,
  onUploadGauge, onUploadPersiann, onUseSource, onBusyChange, onSavePlot, retrieve,
}: {
  gauge: DailyRecord[];
  gaugeName: string;
  gaugeFileName?: string;
  stationLatitude: string;
  stationLongitude: string;
  disabled: boolean;
  onUploadGauge: (file: File) => Promise<string>;
  onUploadPersiann: (file: File, point: Pick<PointRequest, "latitude" | "longitude">) => Promise<Omit<UploadedSource, "fileName">>;
  onUseSource: (source: ComparableSource, point: Pick<PointRequest, "latitude" | "longitude">, uploaded?: UploadedSource) => void;
  onBusyChange: (busy: boolean) => void;
  onSavePlot: (blob: Blob, name: string) => void;
  retrieve: (
    source: ComparableSource, request: PointRequest, reportProgress: (message: string) => void, signal: AbortSignal,
  ) => Promise<DailyRecord[]>;
}) {
  const [selected, setSelected] = useState<ComparableSource[]>(DEFAULT_SOURCES);
  const [point, setPoint] = useState({ latitude: stationLatitude, longitude: stationLongitude });
  const [dates, setDates] = useState({ start: "", end: "" });
  const [metric, setMetric] = useState<RankingMetric>("meanAbsoluteShap");
  const [plotMode, setPlotMode] = useState<"beeswarm" | "importance">("beeswarm");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [persiann, setPersiann] = useState<UploadedSource | null>(null);
  const [persiannMessage, setPersiannMessage] = useState("");
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<PrecipitationComparison | null>(null);
  const [eventDate, setEventDate] = useState("");
  const active = useRef<AbortController | null>(null);
  const cache = useRef(new Map<ComparableSource, { key: string; records: DailyRecord[] }>());

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    onBusyChange(false);
  }, [onBusyChange]);

  function clearResult() {
    setResult(null);
    setStatus("");
  }

  async function uploadGauge(file?: File) {
    if (!file || uploading || busy) return;
    setUploading(true);
    try {
      const message = await onUploadGauge(file);
      clearResult();
      setDates({ start: "", end: "" });
      setPoint({ latitude: "", longitude: "" });
      setPersiann(null);
      setPersiannMessage("");
      setUploadMessage(message);
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : "Could not read the daily gauge file.");
    } finally {
      setUploading(false);
    }
  }

  async function uploadPersiann(file?: File) {
    if (!file || uploading || busy) return;
    setUploading(true);
    try {
      const imported = await onUploadPersiann(file, { latitude: Number(point.latitude), longitude: Number(point.longitude) });
      setPersiann({ fileName: file.name, ...imported });
      clearResult();
      setPersiannMessage(`Loaded ${imported.records.length.toLocaleString()} daily PERSIANN-CDR values from ${file.name}.`);
    } catch (error) {
      setPersiannMessage(error instanceof Error ? error.message : "Could not read the PERSIANN-CDR file.");
    } finally {
      setUploading(false);
    }
  }

  function updatePoint(next: typeof point) {
    setPoint(next);
    clearResult();
    setPersiann(null);
    setPersiannMessage("");
  }

  async function run() {
    if (active.current || disabled || uploading || selected.length < 2) return;
    const latitude = Number(point.latitude), longitude = Number(point.longitude);
    if (!point.latitude.trim() || !point.longitude.trim() ||
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      setStatus("Enter the latitude and longitude of the uploaded gauge.");
      return;
    }

    const gaugeStart = gauge[0]?.date, gaugeEnd = gauge.at(-1)?.date;
    if (!gaugeStart || !gaugeEnd) return;
    const start = [gaugeStart, dates.start, ...selected.map(id => LIVE_SOURCE_CONFIG[id].firstDate)].sort().at(-1)!;
    const archiveEnds = selected.map(onlineSourceLastDate).filter(date => date !== undefined);
    const end = [gaugeEnd, dates.end || gaugeEnd, ...archiveEnds].sort()[0];
    const reference = gauge.filter(row => row.date >= start && row.date <= end);
    const eligibleGaugeYears = annualMaxima(reference, 1).length;
    if (eligibleGaugeYears < 2) {
      setStatus(`The available gauge range ${start <= end ? `${start} to ${end}` : "after accounting for source start dates"} has ${eligibleGaugeYears} eligible years. Choose a date range and sources with at least two gauge years that have 90% daily coverage.`);
      return;
    }

    clearResult();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    onBusyChange(true);
    const request = { start, end, latitude, longitude };
    const key = JSON.stringify(request);
    try {
      const candidates: { source: ComparableSource; records: DailyRecord[] }[] = [];
      for (const [index, source] of selected.entries()) {
        controller.signal.throwIfAborted();
        const label = `${index + 1}/${selected.length} · ${SOURCE_META[source].short}`;
        if (source === "persiannCdr" && persiann) {
          candidates.push({ source, records: persiann.records });
          continue;
        }
        setStatus(`${label} · retrieving ${start} to ${end}…`);
        try {
          const cached = cache.current.get(source);
          const records = cached?.key === key ? cached.records : await retrieve(
            source, request, message => setStatus(`${label} · ${message}`), controller.signal,
          );
          controller.signal.throwIfAborted();
          cache.current.set(source, { key, records });
          candidates.push({ source, records });
        } catch (error) {
          controller.signal.throwIfAborted();
          const message = error instanceof Error ? error.message : "Retry the comparison.";
          const recovery = source === "persiannCdr" ? " You can upload its daily file for these coordinates and run the comparison again." : "";
          throw new Error(`${SOURCE_META[source].short} retrieval failed. ${message}${recovery}`);
        }
      }
      const comparison = comparePrecipitationSources(reference, candidates);
      setResult(comparison);
      if (metric === "heavyMae" && !comparison.heavyDayCount) setMetric("rmse");
      const wettest = comparison.events.reduce((largest, current) =>
        current.gaugeMm > largest.gaugeMm ? current : largest,
      );
      setEventDate(wettest.date);
      setStatus(`Compared ${candidates.length} sources at the gauge from ${start} to ${end}. The scores use the matched validation dates shown below.`);
    } catch (error) {
      if (active.current !== controller) return;
      setStatus(controller.signal.aborted
        ? "Comparison cancelled. Completed source downloads can be reused during a retry."
        : error instanceof Error ? error.message : "The source comparison could not be completed.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        onBusyChange(false);
      }
    }
  }

  const ranked = result ? rankPrecipitationSources(result.scores, metric) : [];
  const rankByShap = metric === "meanAbsoluteShap";
  const shapRanked = rankByShap || !result ? ranked : rankPrecipitationSources(result.scores);
  const shapRanks = new Map(shapRanked.map(row => [row.source, row.rank]));
  const selectedEvent = result?.events.find(day => day.date === eventDate);
  const leaders = ranked.filter(row => row.rank === 1);
  const winner = leaders[0];
  const plotReference = `${(gaugeName.trim() || "Daily gauge").slice(0, 60)} · ${Number(point.latitude).toFixed(4)}°, ${Number(point.longitude).toFixed(4)}°`;

  return (
    <div className="source-comparison-content">
      <section className="panel source-ranking-reference" aria-labelledby="source-ranking-gauge">
        <div>
          <h2 id="source-ranking-gauge">Daily gauge reference</h2>
          <p>Upload daily rainfall totals in millimetres. Match the gauge accumulation window to the product days.</p>
          {gauge.length > 0 && <p className="field-note">{gaugeFileName ?? gaugeName} · {gauge.length.toLocaleString()} accepted days · {gauge[0].date} to {gauge.at(-1)?.date}</p>}
        </div>
        <label className="source-ranking-file">Gauge workbook or CSV
          <input type="file" accept=".xlsx,.xls,.csv" disabled={busy || uploading} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void uploadGauge(file);
          }} />
        </label>
        {(uploading || uploadMessage) && <p className="source-ranking-upload-status" role="status">{uploading ? "Reading the gauge file…" : uploadMessage}</p>}
      </section>
      {gauge.length > 0 && (
          <form className="panel source-ranking-settings" onSubmit={event => { event.preventDefault(); void run(); }}>
            <h2>Comparison settings</h2>
            <div className="source-comparison-fields">
              <label>Gauge latitude
                <input type="number" min="-90" max="90" step="any" required value={point.latitude} disabled={busy || uploading}
                  onChange={event => updatePoint({ ...point, latitude: event.target.value })} />
              </label>
              <label>Gauge longitude
                <input type="number" min="-180" max="180" step="any" required value={point.longitude} disabled={busy || uploading}
                  onChange={event => updatePoint({ ...point, longitude: event.target.value })} />
              </label>
              <label>Comparison start
                <input type="date" value={dates.start} min={gauge[0].date} max={gauge.at(-1)?.date} disabled={busy}
                  onChange={event => { setDates({ ...dates, start: event.target.value }); clearResult(); }} />
              </label>
              <label>Comparison end
                <input type="date" value={dates.end} min={gauge[0].date} max={gauge.at(-1)?.date} disabled={busy}
                  onChange={event => { setDates({ ...dates, end: event.target.value }); clearResult(); }} />
              </label>
            </div>
            <p className="field-note">Blank dates use the gauge span and the availability limits of the selected products.</p>
            <fieldset className="source-comparison-choices" disabled={busy}>
              <legend>Daily sources</legend>
              {SOURCES.map(source => (
                <label key={source}>
                  <input type="checkbox" checked={selected.includes(source)}
                    onChange={event => {
                      setSelected(event.target.checked ? [...selected, source] : selected.filter(id => id !== source));
                      clearResult();
                    }} />
                  <span>{SOURCE_META[source].short}{source === "merra2" && " (1980–2019)"}</span>
                </label>
              ))}
            </fieldset>
            {selected.includes("persiannCdr") && (
              <div className="source-ranking-provider-file">
                <label>PERSIANN-CDR daily file (optional)
                  <input type="file" accept=".csv,.xlsx,.xls" disabled={busy || uploading || !point.latitude.trim() || !point.longitude.trim()}
                    onChange={event => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      void uploadPersiann(file);
                    }} />
                </label>
                <p className="field-note">Enter the gauge coordinates first. Upload a NOAA point CSV or a file with Date and Precipitation (mm) columns for that location. The Atlas uses NOAA’s online series when this field is empty.</p>
                {persiannMessage && <p role="status">{persiannMessage}</p>}
                {persiann && <button type="button" className="secondary-action" disabled={busy} onClick={() => {
                  setPersiann(null);
                  setPersiannMessage("");
                  clearResult();
                }}>Use online PERSIANN-CDR</button>}
              </div>
            )}
            <div className="source-comparison-actions">
              <label>Rank by
                <select value={metric} disabled={busy} onChange={event => setMetric(event.target.value as RankingMetric)}>
                  {Object.entries(SOURCE_RANKING_METRICS).map(([key, label]) => (
                    <option key={key} value={key} disabled={key === "heavyMae" && result?.heavyDayCount === 0}>{label}</option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy || uploading || disabled || selected.length < 2}>Compare selected sources</button>
              {busy && <button type="button" className="secondary-action" onClick={() => active.current?.abort()}>Cancel</button>}
            </div>
            {selected.length < 2 && <p className="field-note">Choose at least two daily sources.</p>}
          </form>
        )}
        {status && <p role="status">{status}</p>}
        {result && winner && (
          <section className="panel source-comparison-results" aria-label="Precipitation source ranking results">
            <h2>Ranking results</h2>
            <p>Training years {result.trainingYears.join(", ")} · {result.trainingDays.toLocaleString()} days. Validation years {result.validationYears.join(", ")} · {result.validationDays.toLocaleString()} days from {result.validationStart} to {result.validationEnd}.</p>
            <p className="field-note">SHAP rank 1 has the largest mean absolute contribution to the combined rainfall model. Equal values share a rank. The gauge errors show each product’s standalone accuracy.</p>
            {persiann && selected.includes("persiannCdr") && <p className="field-note">PERSIANN-CDR validation depths came from {persiann.fileName}.</p>}
            <p className="field-note">{result.heavyDayCount
              ? `Heavy-rain MAE uses ${result.heavyDayCount.toLocaleString()} validation days with gauge rainfall at or above ${amount(result.heavyThresholdMm)} mm.`
              : "The validation years have no days meeting the training wet-day threshold. Use the annual-maximum error or all-day RMSE for this comparison."}</p>
            <div className="shap-plot-switch" role="group" aria-label="SHAP plot type">
              <button type="button" aria-pressed={plotMode === "beeswarm"} onClick={() => setPlotMode("beeswarm")}>Beeswarm</button>
              <button type="button" aria-pressed={plotMode === "importance"} onClick={() => setPlotMode("importance")}>Mean importance</button>
            </div>
            {plotMode === "beeswarm" ? <ShapBeeswarmPlot result={result} reference={plotReference} onSave={onSavePlot} /> : (
              <ShapImportancePlot
                rows={shapRanked.map(row => ({ ...row, label: SOURCE_META[row.source].short }))}
                validationLabel={`${result.validationDays.toLocaleString()} shared validation days · ${result.validationStart} to ${result.validationEnd}`}
                reference={plotReference}
                onSave={onSavePlot}
              />
            )}
            <div className="table-scroll" role="region" aria-label="Precipitation source SHAP ranks and validation scores" tabIndex={0}>
              <table>
                <thead><tr>
                  <th scope="col">Source</th>
                  <th scope="col">SHAP rank</th>
                  <th scope="col" aria-sort={rankByShap ? "descending" : undefined}>Mean absolute SHAP (mm)</th>
                  <th scope="col" aria-sort={metric === "heavyMae" ? "ascending" : undefined}>Heavy-rain MAE (mm)</th>
                  <th scope="col" aria-sort={metric === "maximaMae" ? "ascending" : undefined}>Annual-maximum MAE (mm)</th>
                  <th scope="col" aria-sort={metric === "rmse" ? "ascending" : undefined}>All-day RMSE (mm)</th>
                  <th scope="col">Bias (%)</th>
                </tr></thead>
                <tbody>{ranked.map(row => (
                  <tr key={row.source}><th scope="row">{SOURCE_META[row.source].short}</th><td>{shapRanks.get(row.source)}</td>
                    <td>{amount(row.meanAbsoluteShap)}</td><td>{amount(row.heavyMae)}</td>
                    <td>{amount(row.maximaMae)}</td><td>{amount(row.rmse)}</td><td>{amount(row.biasPercent)}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <div className="source-comparison-recommendation">
              <strong>{leaders.length > 1 ? "Top scores tied" : `${rankByShap ? "Highest" : "Lowest"} ${SOURCE_RANKING_METRICS[metric]} · ${SOURCE_META[winner.source].short}`}</strong>
              <span>Scores apply to the gauge, period, daily interval and products evaluated here.</span>
              <div className="source-comparison-actions">{leaders.map(row => (
                <button key={row.source} type="button" disabled={disabled || uploading} onClick={() => onUseSource(row.source, {
                  latitude: Number(point.latitude), longitude: Number(point.longitude),
                }, row.source === "persiannCdr" ? persiann ?? undefined : undefined)}>Use {SOURCE_META[row.source].short} for point IDF</button>
              ))}</div>
            </div>
            <h3>SHAP contributions on a validation day</h3>
            <p>The combined model used the training years. Validation RMSE is {amount(result.modelRmse)} mm. Predicting the training gauge mean every day gives {amount(result.baselineRmse)} mm.</p>
            {result.modelRmse >= result.baselineRmse && <p className="field-note">The combined model did not improve on the baseline in these validation years. The SHAP chart describes that model’s predictions.</p>}
            <label className="source-comparison-date">Explain a validation day
              <input type="date" min={result.validationStart} max={result.validationEnd} value={eventDate}
                onChange={event => setEventDate(event.target.value)} />
            </label>
            {selectedEvent ? (
              <p>Training mean {amount(result.model.baseMm)} mm
                {result.scores.map((row, index) => {
                  const value = selectedEvent.shapMm[index];
                  return <span key={row.source}> {value < 0 ? "−" : "+"} {amount(Math.abs(value))} ({SOURCE_META[row.source].short})</span>;
                })}
                {" = "}{amount(selectedEvent.predictionMm)} mm model estimate. Gauge total {amount(selectedEvent.gaugeMm)} mm.
              </p>
            ) : <p>No matched validation record for that date.</p>}
          </section>
        )}
        <details className="source-comparison-method">
          <summary>How ranking and SHAP work</summary>
          <p>Keep calendar years with at least 90% of dates shared by the gauge and every chosen product. Fit the diagnostic model on the earlier years and reserve the latest fifth, rounded up, for validation. Heavy days meet the 95th percentile of training gauge wet days (at least 1 mm). MAE is mean absolute error. RMSE is root mean square error. For error rankings, lower errors rank first and all-day RMSE breaks ties.</p>
          <p>SHAP stands for SHapley Additive exPlanations. For the combined ridge regression, each source contribution is its fitted coefficient times its departure from the source’s training mean. The training gauge mean plus the signed contributions equals the model estimate. The Atlas averages their absolute magnitudes across validation days and ranks the largest first. Correlated products can share influence. <a href="https://github.com/shap/shap/blob/master/shap/explainers/_linear.py" target="_blank" rel="noreferrer">Linear SHAP method</a></p>
        </details>
    </div>
  );
}
