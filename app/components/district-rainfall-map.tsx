"use client";

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { OnlineGeometry, OnlineTemporalResolution } from '../../lib/online-precipitation';
import { LIVE_SOURCE_CONFIG } from '../../lib/online-precipitation';
import { mmHrToInchHr } from '../../lib/rainfall-units';
import { precipitationColor, type SpatialRainSnapshot, type SpatialReanalysisSource } from '../../lib/spatial-precipitation';
import DistrictSelector from './district-selector';
import { PrecipitationGridLayer, projectPrecipitationPolygon } from './precipitation-polygon-layer';

export type DistrictRainfallSource = SpatialReanalysisSource | 'cmip6';
type DistrictRainfallBoundary = { geometry: OnlineGeometry; name: string; code: string; version: string };
type RainfallSelection = { boundary: DistrictRainfallBoundary; key: string };
type RainfallState = RainfallSelection & { status: 'loading' | 'ready' | 'error'; snapshot?: SpatialRainSnapshot; message?: string };

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
const NO_CELLS: SpatialRainSnapshot['cells'] = [];

export default function DistrictRainfallMap({ district, boundary, onDistrictChange, cmip, retrieveGrid }: {
  district: string;
  boundary: DistrictRainfallBoundary | null;
  onDistrictChange: (district: string) => void;
  cmip?: { label: string; startDate: string; endDate: string };
  retrieveGrid: (
    source: DistrictRainfallSource, geometry: OnlineGeometry, date: string,
    resolution: OnlineTemporalResolution, signal: AbortSignal,
  ) => Promise<SpatialRainSnapshot>;
}) {
  const [source, setSource] = useState<DistrictRainfallSource>('era5');
  const [interval, setInterval] = useState<OnlineTemporalResolution>('daily');
  const [date, setDate] = useState('');
  const [hour, setHour] = useState(HOURS[0]);
  const [rainfall, setRainfall] = useState<RainfallState | null>(null);
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const run = useRef<(RainfallSelection & { controller: AbortController }) | null>(null);
  const clip = useId().replaceAll(':', '');

  const useModel = source === 'cmip6';
  const resolution = useModel ? 'daily' : interval;
  const timestamp = resolution === 'daily' ? date : `${date}T${hour}`;
  const key = [source, resolution, timestamp, useModel ? cmip?.label : ''].join('|');
  const active = rainfall && rainfall.boundary === boundary && rainfall.key === key ? rainfall : null;
  const snapshot = active?.snapshot;
  const cells = snapshot?.cells ?? NO_CELLS;
  const map = useMemo(() => boundary ? projectPrecipitationPolygon(boundary.geometry, cells) : null, [boundary, cells]);
  const maximum = cells.reduce((max, cell) => Math.max(max, cell.precipitationMm ?? 0), 0);
  const location = selectedCell === null ? null : cells[selectedCell];
  const ready = Boolean(boundary && date && (!useModel || cmip));
  const limitStart = source === 'cmip6' ? cmip?.startDate : LIVE_SOURCE_CONFIG[source].firstDate;
  const limitEnd = useModel ? cmip?.endDate : undefined;

  useEffect(() => () => {
    const request = run.current;
    if (request && request.boundary === boundary && request.key === key) request.controller.abort();
  }, [boundary, key]);

  async function showRainfall() {
    if (!boundary || !ready) return;
    run.current?.controller.abort();
    const request = { boundary, key, controller: new AbortController() };
    run.current = request;
    const { controller, ...selection } = request;
    setRainfall({ ...selection, status: 'loading' });
    setSelectedCell(null);
    try {
      const snapshot = await retrieveGrid(source, boundary.geometry, timestamp, resolution, controller.signal);
      controller.signal.throwIfAborted();
      if (snapshot.timestamp !== timestamp) throw new Error('The source returned a different rainfall interval.');
      if (run.current === request) setRainfall({ ...selection, status: 'ready', snapshot });
    } catch (error) {
      if (run.current === request) setRainfall(controller.signal.aborted ? null : {
        ...selection, status: 'error', message: error instanceof Error ? error.message : 'District rainfall retrieval failed.',
      });
    } finally {
      if (run.current === request) run.current = null;
    }
  }

  return <section className="district-grid-rainfall-map" id="district-grid-rainfall-map" aria-labelledby="district-grid-rainfall-heading">
    <h3 id="district-grid-rainfall-heading">District grid rainfall map</h3>
    <p>Choose a district, source and UTC date to see rainfall depth across the district polygon.</p>
    <div className="formgrid">
      <DistrictSelector district={district} onChange={onDistrictChange} />
      <div>
        {boundary ? <p><strong>{boundary.name}</strong> · {boundary.code}<br />{boundary.version}</p>
          : <p role="status">Waiting for the permanent district boundary.</p>}
      </div>
    </div>
    <form onSubmit={event => { event.preventDefault(); void showRainfall(); }}>
      <div className="formgrid">
        <label>District rainfall source
          <select value={source} onChange={event => setSource(event.target.value as DistrictRainfallSource)}>
            <option value="era5">ERA5 reanalysis</option>
            <option value="ifs">ECMWF IFS analysis</option>
            <option value="cmip6">NASA NEX-GDDP-CMIP6</option>
          </select>
        </label>
        <label>District rainfall interval
          <select disabled={useModel} value={resolution} onChange={event => setInterval(event.target.value as OnlineTemporalResolution)}>
            <option value="daily">Daily depth</option>
            <option value="hourly">Hourly depth</option>
          </select>
        </label>
        <label>District rainfall date (UTC)
          <input type="date" value={date} min={limitStart} max={limitEnd} required onChange={event => setDate(event.target.value)} />
        </label>
        {resolution === 'hourly' && <label>District rainfall hour (UTC)
          <select value={hour} onChange={event => setHour(event.target.value)}>
            {HOURS.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>}
      </div>
      {useModel && <p>{cmip?.label ?? 'Choose an individual model under Daily CMIP6 projections to map its raw daily values.'}</p>}
      <div className="report-actions">
        <button type="submit" disabled={!ready || active?.status === 'loading'}>
          {active?.status === 'loading' ? 'Retrieving district rainfall…' : 'Show district rainfall'}
        </button>
      </div>
    </form>
    {active?.message && <p role="status" className="report-note">{active.message}</p>}

    {map && <>
      <div className="district-grid-rainfall-figure">
        <svg viewBox="0 0 660 405" role="group" aria-label="Rainfall depth across the district polygon">
          <defs><clipPath id={clip}>{map.paths.map((path, index) => <path key={index} d={path} clipRule="evenodd" />)}</clipPath></defs>
          <rect width="660" height="405" fill="#f7fafb" />
          <text x="20" y="28" fill="#173b5c" fontSize="16" fontWeight="700">{boundary?.name}</text>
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
