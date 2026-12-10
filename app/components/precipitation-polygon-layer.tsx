import { cmip6GeometryBounds } from '../../lib/cmip6-online';
import type { OnlineGeometry } from '../../lib/online-precipitation';
import { precipitationColor, type SpatialRainCell } from '../../lib/spatial-precipitation';

export function projectPrecipitationPolygon(geometry: OnlineGeometry, cells: readonly SpatialRainCell[]) {
  let { west, east, south, north } = cmip6GeometryBounds(geometry);
  for (const cell of cells) {
    const halfWidth = (cell.longitudeSize ?? 0) / 2;
    const halfHeight = (cell.latitudeSize ?? 0) / 2;
    west = Math.min(west, cell.longitude - halfWidth);
    east = Math.max(east, cell.longitude + halfWidth);
    south = Math.min(south, cell.latitude - halfHeight);
    north = Math.max(north, cell.latitude + halfHeight);
  }
  const cosine = Math.cos((north + south) / 2 * Math.PI / 180);
  const width = Math.max(.001, (east - west) * cosine);
  const height = Math.max(.001, north - south);
  const scale = Math.min(570 / width, 250 / height);
  const x = (longitude: number) => (660 - width * scale) / 2 + (longitude - west) * cosine * scale;
  const y = (latitude: number) => 75 + (250 - height * scale) / 2 + (north - latitude) * scale;
  const ring = (points: number[][]) => points.map(([longitude, latitude], index) =>
    `${index ? 'L' : 'M'}${x(longitude).toFixed(2)},${y(latitude).toFixed(2)}`,
  ).join(' ') + ' Z';
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const paths = polygons.map(polygon => polygon.map(ring).join(' '));
  return { x, y, paths, path: paths.join(' ') };
}

export function PrecipitationGridLayer({ map, clip, cells, maximum, selected, onSelect }: {
  map: ReturnType<typeof projectPrecipitationPolygon>;
  clip: string;
  cells: readonly SpatialRainCell[];
  maximum: number;
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  return <>
    <g clipPath={`url(#${clip})`}>
      {cells.map((cell, index) => {
        if (!cell.latitudeSize || !cell.longitudeSize) return null;
        const halfWidth = cell.longitudeSize / 2;
        const halfHeight = cell.latitudeSize / 2;
        const left = map.x(cell.longitude - halfWidth);
        const top = map.y(cell.latitude + halfHeight);
        return <rect key={index} x={left} y={top}
          width={map.x(cell.longitude + halfWidth) - left}
          height={map.y(cell.latitude - halfHeight) - top}
          fill={precipitationColor(cell.precipitationMm, maximum)} stroke="white" strokeWidth=".8"
          onPointerEnter={() => onSelect(index)}>
          <title>{sampleLabel(cell)}</title>
        </rect>;
      })}
    </g>
    {cells.map((cell, index) => <circle key={index} cx={map.x(cell.longitude)} cy={map.y(cell.latitude)}
      r={selected === index ? 7 : 5} fill={precipitationColor(cell.precipitationMm, maximum)}
      stroke="#173b5c" strokeWidth="1.5" tabIndex={0} role="button" aria-label={sampleLabel(cell)}
      onFocus={() => onSelect(index)} onClick={() => onSelect(index)} onPointerEnter={() => onSelect(index)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(index);
        }
      }}>
      <title>{sampleLabel(cell)}</title>
    </circle>)}
  </>;
}

function sampleLabel(cell: SpatialRainCell) {
  const depth = cell.precipitationMm === null ? 'No data' : `${cell.precipitationMm} mm`;
  return `Source sample ${cell.latitude}, ${cell.longitude}: ${depth}`;
}
