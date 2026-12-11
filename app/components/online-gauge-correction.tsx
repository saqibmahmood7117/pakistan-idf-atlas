import { STATION_SCALING_REFERENCE, type MonthlyStationFactor, type StationBiasCorrection, type StationRainfall } from '../../lib/online-gauge-correction';

export function StationBiasFactorTable({ months }: { months: MonthlyStationFactor[] }) {
  return <table>
    <caption>Monthly precipitation correction factors</caption>
    <thead><tr>
      <th scope="col">Month</th>
      <th scope="col">Paired days</th>
      <th scope="col">Gauge mean (mm/day)</th>
      <th scope="col">Source mean (mm/day)</th>
      <th scope="col">Factor</th>
    </tr></thead>
    <tbody>{months.map(month => <tr key={month.month}>
      <th scope="row">{month.monthName}</th>
      <td>{month.matchedDays.toLocaleString()}</td>
      <td>{month.gaugeMeanMmDay?.toPrecision(5) ?? '—'}</td>
      <td>{month.sourceMeanMmDay?.toPrecision(5) ?? '—'}</td>
      <td>{month.factor === null ? <>{month.status}<small>{month.reason}</small></> : `${month.factor.toPrecision(7)}×`}</td>
    </tr>)}</tbody>
  </table>;
}

export default function OnlineGaugeCorrection({ enabled, onEnable, gauge, onUpload, uploadMessage,
  latitude, longitude, onLatitude, onLongitude, busy, fit, status, hourly, resultsReady,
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
}) {
  return <section className="gcm-validation-card online-gauge-correction" aria-labelledby="online-gauge-title">
    <div>
      <h3 id="online-gauge-title">Gauge-based bias correction</h3>
      <label className="cmip-browser-archive">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={event => onEnable(event.target.checked)} />
        Apply station bias correction
      </label>
    </div>
    {enabled && <>
      <p>Use daily rainfall totals from the station. The Atlas retrieves the selected source at the station coordinates.</p>
      <div className="formgrid">
        <label>Gauge latitude
          <input type="number" min="-90" max="90" step="any" inputMode="decimal" value={latitude}
            disabled={busy} onChange={event => onLatitude(event.target.value)} />
        </label>
        <label>Gauge longitude
          <input type="number" min="-180" max="180" step="any" inputMode="decimal" value={longitude}
            disabled={busy} onChange={event => onLongitude(event.target.value)} />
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
        {` from ${gauge.records[0].date} to ${gauge.records.at(-1)!.date}`}</p>}
      {uploadMessage && <p role="status">{uploadMessage}</p>}
      <p>Monthly linear scaling groups the paired dates by calendar month across all overlap years. Each month's factor is its mean gauge depth divided by its mean raw source depth. Include dry days and use matching accumulation windows.</p>
      <p>For example, July means of 6.0 and 4.8 mm/day give a July factor of 1.25. A raw July depth of 40 mm becomes 50 mm. The Atlas applies the monthly factors before calculating annual maxima. <a href={STATION_SCALING_REFERENCE.url} target="_blank" rel="noreferrer">{STATION_SCALING_REFERENCE.label}</a></p>
      {hourly && <p>Hourly calibration uses complete UTC daily totals. Each retrieved hour uses the factor of its rainfall day. An hour ending at midnight belongs to the preceding day.</p>}
      <div aria-live="polite">
        {fit && fit.matchedDays > 0 && <p><strong>{fit.matchedDays.toLocaleString()} paired days</strong> from {fit.firstDate} to {fit.lastDate}</p>}
        {status && <p className="gcm-validation-message">{status}</p>}
      </div>
      {fit && fit.months.length > 0 && <div className="table-scroll online-gauge-factors">
        <StationBiasFactorTable months={fit.months} />
      </div>}
      {fit && !fit.reason && resultsReady && <a href="#idf-results">View corrected IDF curves</a>}
    </>}
  </section>;
}
