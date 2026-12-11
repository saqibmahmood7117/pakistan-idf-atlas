import type { StationBiasCorrection, StationRainfall } from '../../lib/online-gauge-correction';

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
      <p>The factor is the gauge total divided by the online total for matching dates. The Atlas multiplies each retrieved depth by that factor before fitting the IDF curves. Use matching daily accumulation windows.</p>
      {hourly && <p>For hourly sources, calibration uses complete UTC daily totals. The factor then applies to each retrieved hour.</p>}
      <div aria-live="polite">
        {fit?.status === 'ready' ? <div className="gcm-evidence-grid">
          <div><span>Correction factor</span><strong>{fit.factor.toPrecision(8)}×</strong></div>
          <div><span>Matched daily records</span><strong>{fit.matchedDays.toLocaleString()} days</strong><small>{fit.firstDate} to {fit.lastDate}</small></div>
          <div><span>Matched rainfall totals</span><strong>{fit.gaugeTotalMm.toFixed(2)} mm gauge · {fit.sourceTotalMm.toFixed(2)} mm online</strong></div>
        </div> : status && <p className="gcm-validation-message">{status}</p>}
      </div>
      {fit?.status === 'ready' && resultsReady && <a href="#idf-results">View corrected IDF curves</a>}
    </>}
  </section>;
}
