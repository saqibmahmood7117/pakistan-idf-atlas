import { useState } from 'react';
import {
  STATION_CORRECTION_METHODS, STATION_MONTH_NAMES, stationCorrectionUsesDailyTotals,
  type StationAnnualDepths, type StationBiasCorrection, type StationCorrectionMethod, type StationPeriodCorrection,
  type StationRainfall,
} from '../../lib/online-gauge-correction';

export function StationBiasFactorTable({ fit, periods = fit.periods }: {
  fit: StationBiasCorrection;
  periods?: StationPeriodCorrection[];
}) {
  const annual = fit.method === 'yearly';
  const quantile = fit.method === 'quantile';
  const loci = fit.method === 'loci';
  const unit = annual ? 'mm/year' : 'mm/day';
  return <table>
    <caption>{STATION_CORRECTION_METHODS[fit.method].table}</caption>
    <thead><tr>
      <th scope="col">{annual ? 'Calibration period' : fit.method === 'daily' ? 'Calendar day' : 'Month'}</th>
      <th scope="col">{annual ? 'Paired years' : 'Paired days'}</th>
      <th scope="col">Gauge mean ({unit})</th>
      <th scope="col">Source mean ({unit})</th>
      {loci && <th scope="col">Cutoff (mm)</th>}
      <th scope="col">{quantile ? 'Mapping' : 'Factor'}</th>
    </tr></thead>
    <tbody>{periods.map(period => <tr key={period.key}>
      <th scope="row">{period.label}</th>
      <td>{(annual ? fit.completeYears.length : period.matchedDays).toLocaleString()}</td>
      <td>{period.gaugeMeanMm?.toPrecision(5) ?? '—'}</td>
      <td>{period.sourceMeanMm?.toPrecision(5) ?? '—'}</td>
      {loci && <td>{period.thresholdMm?.toPrecision(5) ?? '—'}</td>}
      <td>{period.mapping ? `${period.mapping.length.toLocaleString()} points`
        : period.factor === null ? <>{period.status}<small>{period.reason}</small></> : `${period.factor.toPrecision(7)}×`}</td>
    </tr>)}</tbody>
  </table>;
}

export function StationAnnualDepthTable({ annual }: { annual: StationAnnualDepths }) {
  const complete = annual.rows.filter(row => row.complete);
  const total = (value: number | null) => value === null ? '—' : value.toFixed(2);
  return <>
    {complete.length ? <>
      <p>Across {complete.length.toLocaleString()} complete source years, mean annual depth is {total(annual.rawMeanMm)} mm/year before correction and {total(annual.correctedMeanMm)} mm/year after correction.</p>
      <table>
        <caption>Complete calendar-year rainfall totals</caption>
        <thead><tr><th scope="col">Year</th><th scope="col">Raw (mm)</th><th scope="col">Corrected (mm)</th><th scope="col">Gauge (mm)</th></tr></thead>
        <tbody>{complete.map(row => <tr key={row.year}>
          <th scope="row">{row.year}</th><td>{total(row.rawMm)}</td><td>{total(row.correctedMm)}</td><td>{total(row.gaugeMm)}</td>
        </tr>)}</tbody>
      </table>
    </> : <p>The selected source record has no complete calendar years to compare.</p>}
    {complete.length < annual.rows.length && <p>The Excel export lists partial years and their coverage.</p>}
  </>;
}

export default function OnlineGaugeCorrection({ enabled, onEnable, gauge, onUpload, uploadMessage,
  latitude, longitude, onLatitude, onLongitude, busy, fit, status, hourly, resultsReady,
  method, onMethod, annual,
}: {
  enabled: boolean;
  onEnable: (enabled: boolean) => void;
  gauge: StationRainfall | null;
  onUpload: (file: File) => void;
  uploadMessage: string;
  latitude: string;
  longitude: string;
  onLatitude: (value: string) => void;
  onLongitude: (value: string) => void;
  busy: boolean;
  fit: StationBiasCorrection | null;
  status: string;
  hourly: boolean;
  resultsReady: boolean;
  method: StationCorrectionMethod;
  onMethod: (method: StationCorrectionMethod) => void;
  annual: StationAnnualDepths | null;
}) {
  const [shownMonth, setShownMonth] = useState<number | null>(null);
  const details = STATION_CORRECTION_METHODS[method];
  const factorMonths = fit?.method === 'daily'
    ? [...new Set(fit.periods.flatMap(period => period.month === null ? [] : [period.month]))]
    : [];
  const factorMonth = shownMonth !== null && factorMonths.includes(shownMonth) ? shownMonth : factorMonths[0];
  const periods = factorMonth === undefined ? fit?.periods : fit?.periods.filter(period => period.month === factorMonth);
  return <section className="gcm-validation-card online-gauge-correction" aria-labelledby="online-gauge-title">
    <div>
      <h3 id="online-gauge-title">Gauge-based bias correction</h3>
      <label className="cmip-browser-archive">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={event => onEnable(event.target.checked)} />
        Apply station bias correction
      </label>
    </div>
    {enabled && <>
      <p>Use daily rainfall totals from the station with matching accumulation windows. The Atlas retrieves the selected source at the gauge coordinates.</p>
      <div className="formgrid">
        <label>Gauge latitude
          <input type="number" min="-90" max="90" step="any" inputMode="decimal" value={latitude}
            disabled={busy} onChange={event => onLatitude(event.target.value)} />
        </label>
        <label>Gauge longitude
          <input type="number" min="-180" max="180" step="any" inputMode="decimal" value={longitude}
            disabled={busy} onChange={event => onLongitude(event.target.value)} />
        </label>
        <label>Station correction method
          <select value={method} disabled={busy} onChange={event => onMethod(event.target.value as StationCorrectionMethod)}>
            {Object.entries(STATION_CORRECTION_METHODS).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}
          </select>
        </label>
        <label className="online-gauge-file">Daily gauge rainfall file
          <input type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onUpload(file);
          }} />
          <small>Excel or CSV with date and rainfall depth in mm</small>
        </label>
      </div>
      {gauge && <p><strong>{gauge.fileName}</strong> · {gauge.records.length.toLocaleString()} daily station values
        { ` from ${gauge.records[0].date} to ${gauge.records.at(-1)!.date}` }</p>}
      {uploadMessage && <p role="status">{uploadMessage}</p>}
      <p>{details.description} <a href={details.referenceUrl} target="_blank" rel="noreferrer">{details.referenceLabel}</a></p>
      <p><code>{details.equation}</code></p>
      {hourly && <p>Calibration uses complete UTC daily totals. The hour ending at midnight belongs to the preceding day.
        {stationCorrectionUsesDailyTotals(method)
          ? ' Each corrected day is redistributed across its original hours. Incomplete source days are excluded.'
          : ' The factor for the rainfall day applies to each hourly depth.'}</p>}
      <div aria-live="polite">
        {fit && fit.matchedDays > 0 && <p><strong>{fit.matchedDays.toLocaleString()} paired days</strong> from {fit.firstDate} to {fit.lastDate}
          {fit.method === 'yearly' && ` · ${fit.completeYears.length} complete paired calendar years`}</p>}
        {!!fit?.excludedIntervals && <p>{fit.excludedIntervals.toLocaleString()} source intervals excluded from incomplete days.</p>}
        {status && <p className="gcm-validation-message">{status}</p>}
      </div>
      {fit && periods?.length ? <>
        {factorMonths.length > 1 && <label>Factor month
          <select value={factorMonth} onChange={event => setShownMonth(Number(event.target.value))}>
            {factorMonths.map(month => <option key={month} value={month}>{STATION_MONTH_NAMES[month - 1]}</option>)}
          </select>
        </label>}
        <div className="table-scroll online-gauge-factors"><StationBiasFactorTable fit={fit} periods={periods} /></div>
      </> : null}
      {annual && <details className="qdm-monthly-audit">
        <summary>Whole-year rainfall depths</summary>
        <div className="table-scroll online-gauge-factors"><StationAnnualDepthTable annual={annual} /></div>
      </details>}
      {fit && !fit.reason && resultsReady && <a href="#idf-results">View corrected IDF curves</a>}
    </>}
  </section>;
}
