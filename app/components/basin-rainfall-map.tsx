"use client";

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { OnlineGeometry, OnlineTemporalResolution } from '../../lib/online-precipitation';
import { LIVE_SOURCE_CONFIG } from '../../lib/online-precipitation';
import { mmHrToInchHr } from '../../lib/rainfall-units';
import { precipitationColor, type SpatialRainSnapshot, type SpatialReanalysisSource } from '../../lib/spatial-precipitation';
import { extractBasinPolygon, type WatershedBoundaryResult, type WatershedGeometryResult } from '../../lib/watershed-geometry';
import { PrecipitationGridLayer, projectPrecipitationPolygon } from './precipitation-polygon-layer';

export type BasinRainfallSource = SpatialReanalysisSource | 'cmip6';
type BasinBoundary = { geometry: OnlineGeometry; label: string };
type BasinSelection = { boundary: BasinBoundary; key: string };
type RainfallState = BasinSelection & { status: 'loading' | 'ready' | 'error'; snapshot?: SpatialRainSnapshot; message?: string };

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
const NO_CELLS: SpatialRainSnapshot['cells'] = [];

function namedWatershed(geometry: OnlineGeometry, latitude: number, longitude: number) {
  return { geometry, label: `MGHydro basin · outlet ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` };
}

export default function BasinRainfallMap({
  watershed, outletLatitude, outletLongitude, setOutletLatitude, setOutletLongitude,
  precision, cmip, retrieveGrid,
}: {
  watershed: WatershedGeometryResult | null;
  outletLatitude: string;
  outletLongitude: string;
  setOutletLatitude: (value: string) => void;
  setOutletLongitude: (value: string) => void;
  precision: 'low' | 'high';
  cmip?: { label: string; startDate: string; endDate: string };
  retrieveGrid: (
    source: BasinRainfallSource, geometry: OnlineGeometry, date: string,
    resolution: OnlineTemporalResolution, signal: AbortSignal,
  ) => Promise<SpatialRainSnapshot>;
}) {
  const [boundary, setBoundary] = useState<BasinBoundary | null>(null);
  const [boundaryBusy, setBoundaryBusy] = useState(false);
  const [boundaryMessage, setBoundaryMessage] = useState('');
  const [source, setSource] = useState<BasinRainfallSource>('era5');
  const [interval, setInterval] = useState<OnlineTemporalResolution>('daily');
  const [date, setDate] = useState('');
  const [hour, setHour] = useState(HOURS[0]);
  const [rainfall, setRainfall] = useState<RainfallState | null>(null);
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const run = useRef<(BasinSelection & { controller: AbortController }) | null>(null);
  const clip = useId().replaceAll(':', '');

  const calculated = useMemo(() => {
    if (!watershed?.watershed) return null;
    try {
      const polygon = extractBasinPolygon(watershed.watershed);
      return polygon ? namedWatershed(polygon, watershed.outletLatitude, watershed.outletLongitude) : null;
    } catch {
      return null;
    }
  }, [watershed]);
  const basin = boundary ?? calculated;
  const useModel = source === 'cmip6';
  const resolution = useModel ? 'daily' : interval;
  const timestamp = resolution === 'daily' ? date : `${date}T${hour}`;
  const key = [source, resolution, timestamp, useModel ? cmip?.label : ''].join('|');
  const active = rainfall && rainfall.boundary === basin && rainfall.key === key ? rainfall : null;
  const snapshot = active?.snapshot;
  const cells = snapshot?.cells ?? NO_CELLS;
  const map = useMemo(() => basin ? projectPrecipitationPolygon(basin.geometry, cells) : null, [basin, cells]);
  const maximum = cells.reduce((max, cell) => Math.max(max, cell.precipitationMm ?? 0), 0);
  const location = selectedCell === null ? null : cells[selectedCell];
  const ready = Boolean(basin && date && (!useModel || cmip));
  const limitStart = source === 'cmip6' ? cmip?.startDate : LIVE_SOURCE_CONFIG[source].firstDate;
  const limitEnd = useModel ? cmip?.endDate : undefined;

  useEffect(() => () => {
    const request = run.current;
    if (request && request.boundary === basin && request.key === key) request.controller.abort();
  }, [basin, key]);

  async function loadBoundary(getBoundary: () => Promise<BasinBoundary>) {
    setBoundaryBusy(true);
    setBoundaryMessage('Loading the basin outline…');
    try {
      const loaded = await getBoundary();
      setBoundary(loaded);
      setBoundaryMessage('Basin outline ready. Choose a rainfall source and date.');
    } catch (error) {
      setBoundaryMessage(error instanceof Error ? error.message : 'The basin outline could not be loaded.');
    } finally {
      setBoundaryBusy(false);
    }
  }

  async function delineate() {
    const latitude = Number(outletLatitude);
    const longitude = Number(outletLongitude);
    if (!outletLatitude.trim() || !outletLongitude.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -60 || latitude > 85 || longitude < -180 || longitude > 180) {
      setBoundaryMessage('Enter an outlet between −60° and 85° latitude and −180° and 180° longitude.');
      return;
    }
    await loadBoundary(async () => {
      const response = await fetch('/api/watershed-geometry', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'boundary', latitude, longitude, precision }),
        signal: AbortSignal.timeout(130_000),
      });
      const payload = await response.json() as { result?: WatershedBoundaryResult; error?: string };
      if (!response.ok || !payload.result) throw new Error(payload.error ?? 'MGHydro could not supply the basin outline.');
      const { geometry, outletLatitude, outletLongitude } = payload.result;
      return namedWatershed(geometry, outletLatitude, outletLongitude);
    });
  }

  async function upload(file: File) {
    await loadBoundary(async () => {
      const data: unknown = file.name.toLowerCase().endsWith('.zip')
        ? await (await import('shpjs')).default(await file.arrayBuffer())
        : JSON.parse(await file.text());
      const geometry = extractBasinPolygon(data);
      if (!geometry) throw new Error('Upload a basin Polygon or MultiPolygon with WGS84 coordinates.');
      return { geometry, label: `Uploaded basin · ${file.name}` };
    });
  }

  async function showRainfall() {
    if (!basin || !ready) return;
    run.current?.controller.abort();
    const request = { boundary: basin, key, controller: new AbortController() };
    run.current = request;
    const { controller, ...selection } = request;
    setRainfall({ ...selection, status: 'loading' });
    setSelectedCell(null);
    try {
      const snapshot = await retrieveGrid(source, basin.geometry, timestamp, resolution, controller.signal);
      controller.signal.throwIfAborted();
      if (snapshot.timestamp !== timestamp) throw new Error('The source returned a different rainfall interval.');
      if (run.current === request) setRainfall({ ...selection, status: 'ready', snapshot });
    } catch (error) {
      if (run.current === request) setRainfall(controller.signal.aborted ? null : {
        ...selection, status: 'error', message: error instanceof Error ? error.message : 'Basin rainfall retrieval failed.',
      });
    } finally {
      if (run.current === request) run.current = null;
    }
  }

  return <section className="basin-rainfall-map" id="basin-rainfall-map" aria-labelledby="basin-rainfall-heading">
    <h3 id="basin-rainfall-heading">Basin rainfall map</h3>
    <p>Use a delineated watershed or upload a basin polygon to view rainfall from the selected source.</p>
    <div className="formgrid">
      <label>Basin outlet latitude
        <input type="number" min="-60" max="85" step="any" value={outletLatitude} onChange={event => setOutletLatitude(event.target.value)} />
      </label>
      <label>Basin outlet longitude
        <input type="number" min="-180" max="180" step="any" value={outletLongitude} onChange={event => setOutletLongitude(event.target.value)} />
      </label>
      <label>Basin polygon file
        <input type="file" accept=".geojson,.json,.zip" disabled={boundaryBusy} onChange={event => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
          event.target.value = '';
        }} />
        <small>GeoJSON or zipped polygon shapefile</small>
      </label>
      <div className="report-actions">
        <button type="button" disabled={boundaryBusy} onClick={delineate}>Delineate basin at outlet</button>
        {boundary && calculated && <button type="button" disabled={boundaryBusy} onClick={() => {
          setBoundary(null);
          setBoundaryMessage('Using the basin from the watershed calculator.');
        }}>Use calculated watershed</button>}
      </div>
    </div>
    {boundaryMessage && <p role="status">{boundaryMessage}</p>}
    {basin && <p><strong>{basin.label}</strong></p>}

    <form onSubmit={event => { event.preventDefault(); void showRainfall(); }}>
      <div className="formgrid">
        <label>Basin rainfall source
          <select value={source} onChange={event => setSource(event.target.value as BasinRainfallSource)}>
            <option value="era5">ERA5 reanalysis</option>
            <option value="ifs">ECMWF IFS analysis</option>
            <option value="cmip6">NASA NEX-GDDP-CMIP6</option>
          </select>
        </label>
        <label>Basin rainfall interval
          <select disabled={useModel} value={resolution} onChange={event => setInterval(event.target.value as OnlineTemporalResolution)}>
            <option value="daily">Daily depth</option>
            <option value="hourly">Hourly depth</option>
          </select>
        </label>
        <label>Basin rainfall date (UTC)
          <input type="date" value={date} min={limitStart} max={limitEnd} required onChange={event => setDate(event.target.value)} />
        </label>
        {resolution === 'hourly' && <label>Basin rainfall hour (UTC)
          <select value={hour} onChange={event => setHour(event.target.value)}>
            {HOURS.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>}
      </div>
      {useModel && <p>{cmip?.label ?? 'Choose an individual model under Daily CMIP6 projections to map its raw daily values.'}</p>}
      <div className="report-actions">
        <button type="submit" disabled={!ready || active?.status === 'loading'}>
          {active?.status === 'loading' ? 'Retrieving basin rainfall…' : 'Show basin rainfall'}
        </button>
      </div>
    </form>
    {active?.message && <p role="status" className="report-note">{active.message}</p>}

    {map && <>
      <div className="basin-rainfall-figure">
        <svg viewBox="0 0 660 405" role="group" aria-label="Rainfall depth across the basin polygon">
          <defs><clipPath id={clip}>{map.paths.map((path, index) => <path key={index} d={path} clipRule="evenodd" />)}</clipPath></defs>
          <rect width="660" height="405" fill="#f7fafb" />
          <text x="20" y="28" fill="#173b5c" fontSize="16" fontWeight="700">Basin polygon</text>
          {snapshot && <text x="20" y="51" fill="#526c76" fontSize="11">{snapshot.timestamp} · {resolution} precipitation depth</text>}
          {map.paths.map((path, index) => <path key={index} d={path} fill="#edf2f3" fillRule="evenodd" />)}
          <PrecipitationGridLayer map={map} clip={clip} cells={cells} maximum={maximum} selected={selectedCell} onSelect={setSelectedCell} />
          <path d={map.path} fill="none" stroke="#173b5c" strokeWidth="1.5" pointerEvents="none" />
          {snapshot && <>
            {Array.from({ length: 10 }, (_, index) => <rect key={index} x={20 + index * 40} y="355" width="40"
              height="12" fill={precipitationColor(maximum * index / 9, maximum)} />)}
            <text x="20" y="386" fontSize="11">0 mm</text>
            <text x="420" y="386" textAnchor="end" fontSize="11">{maximum.toFixed(2)} mm</text>
          </>}
        </svg>
      </div>
      {snapshot && <>
        <p><strong>{snapshot.source}</strong> · {snapshot.note}</p>
        <p aria-live="polite">{location
          ? `Source location ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)} · ${location.precipitationMm === null
            ? 'No data' : `${location.precipitationMm.toFixed(3)} mm / ${mmHrToInchHr(location.precipitationMm).toFixed(3)} inches`}`
          : 'Hover over or select a source location to read its rainfall depth.'}</p>
      </>}
    </>}
  </section>;
}
