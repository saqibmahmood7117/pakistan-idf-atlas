import {
  ERA5_DISTRICT_CELL_LIMIT, ERA5_MULTI_LOCATION_BATCH_SIZE, LIVE_SOURCE_CONFIG,
  reanalysisDistrictGrid, type OnlineGeometry, type OnlineTemporalResolution,
} from './online-precipitation.ts';

export type SpatialRainCell = {
  latitude: number;
  longitude: number;
  precipitationMm: number | null;
  weight?: number;
  latitudeSize?: number;
  longitudeSize?: number;
};
export type SpatialRainSnapshot = {
  timestamp: string;
  cells: SpatialRainCell[];
  source: string;
  note: string;
  retrievedAt: string;
  sourceUrl?: string;
};
export type SpatialReanalysisSource = 'era5' | 'ifs';

export function precipitationColor(value: number | null, max: number) {
  if (value === null || !Number.isFinite(value) || value < 0) return '#dce3e5';
  const q = Math.min(1, Math.max(0, value / Math.max(max, .001)));
  return `rgb(${Math.round(232 - 226 * q)},${Math.round(247 - 138 * q)},${Math.round(246 - 127 * q)})`;
}

type SpatialRequest = {
  source: SpatialReanalysisSource;
  resolution: OnlineTemporalResolution;
  geometry: OnlineGeometry;
  timestamp: string;
  fetchJson: (url: string) => Promise<unknown>;
  sampling?: 'series' | 'map';
};

export async function retrieveOpenMeteoSpatial({
  source, resolution, geometry, timestamp, fetchJson, sampling = 'series',
}: SpatialRequest): Promise<SpatialRainSnapshot> {
  const config = LIVE_SOURCE_CONFIG[source];
  // Each map request covers one day, even when displaying an hour from that day.
  const limit = sampling === 'map' ? ERA5_MULTI_LOCATION_BATCH_SIZE.daily : ERA5_DISTRICT_CELL_LIMIT[resolution];
  const grid = reanalysisDistrictGrid(source, geometry, limit, sampling === 'map' ? 32 : Infinity);
  const variable = resolution === 'daily' ? 'precipitation_sum' : 'precipitation';
  const url = new URL('https://archive-api.open-meteo.com/v1/archive');
  url.searchParams.set('latitude', grid.points.map(point => point.latitude.toFixed(4)).join(','));
  url.searchParams.set('longitude', grid.points.map(point => point.longitude.toFixed(4)).join(','));
  url.searchParams.set('start_date', timestamp.slice(0, 10));
  url.searchParams.set('end_date', timestamp.slice(0, 10));
  url.searchParams.set('models', config.openMeteoModel);
  url.searchParams.set('timezone', 'UTC');
  url.searchParams.set('cell_selection', 'nearest');
  url.searchParams.set(resolution, variable);

  type Payload = {
    latitude?: number;
    longitude?: number;
    daily_units?: { precipitation_sum?: string };
    hourly_units?: { precipitation?: string };
    daily?: { time: string[]; precipitation_sum: (number | null)[] };
    hourly?: { time: string[]; precipitation: (number | null)[] };
  };
  const payload = await fetchJson(url.toString());
  const rows = (Array.isArray(payload) ? payload : [payload]) as Payload[];
  if (rows.length !== grid.points.length) throw new Error('Spatial provider returned an unexpected number of locations.');
  const footprint = source === 'ifs' ? {} : {
    latitudeSize: config.latitudeResolution, longitudeSize: config.longitudeResolution,
  };
  const unique = new Map<string, SpatialRainCell>();
  rows.forEach((row, index) => {
    const daily = resolution === 'daily';
    const unit = daily ? row?.daily_units?.precipitation_sum : row?.hourly_units?.precipitation;
    if (unit !== 'mm') throw new Error('Spatial source must return precipitation depth in mm.');
    const { latitude, longitude } = row;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude))
      throw new Error('Provider did not identify returned grid coordinates.');
    const times = daily ? row.daily?.time : row.hourly?.time;
    const values = daily ? row.daily?.precipitation_sum : row.hourly?.precipitation;
    const timeIndex = times?.indexOf(timestamp) ?? -1;
    const value = values?.[timeIndex];
    const precipitationMm = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    const weight = grid.points[index].weight;
    const key = `${latitude},${longitude}`;
    const previous = unique.get(key);
    if (previous) {
      if (previous.precipitationMm !== precipitationMm)
        throw new Error('Provider returned inconsistent values for the same grid cell.');
      previous.weight = (previous.weight ?? 0) + weight;
    } else unique.set(key, { latitude, longitude, precipitationMm, weight, ...footprint });
  });
  const cells = [...unique.values()];
  if (!cells.some(cell => cell.precipitationMm !== null))
    throw new Error('No valid spatial values were returned for this interval; missing data were not replaced with zero.');
  const locationNote = source === 'ifs'
    ? 'IFS markers show the source locations. The provider supplies precipitation values and coordinates for these samples.'
    : `The map clips ${config.latitudeResolution}° cell footprints to the district boundary.`;
  return {
    timestamp, cells, source: config.dataset, retrievedAt: new Date().toISOString(), sourceUrl: url.toString(),
    note: `Raw source values at ${cells.length} distinct locations from ${grid.points.length} representative district samples. Returned grid centres can lie outside small polygons. ${locationNote} Unshaded areas have no sampled footprint on this map. Provider revisions can change previously retrieved values.`,
  };
}
