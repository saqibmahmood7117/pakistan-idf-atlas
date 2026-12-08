import {
  nasaArchiveChunks, nasaArchiveVariables, type NasaArchiveChunk, type NasaArchiveVariable,
} from "./cmip6-archive-hdf5.ts";
import { CMIP6_PUBLIC_ARCHIVE, cmip6GeometryBounds } from "./cmip6-online.ts";
import { cmip6NetcdfTimeDates, summarizeCmip6Grid, type Cmip6GridLocation } from "./cmip6-netcdf.ts";

export const CMIP6_ARCHIVE_SUBSET_SERVICE = "NASA Open Data archive · server-side native subset";
const PAGE_BYTES = 65_536;
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_SUBSET_VALUES = 4_000_000;

function rangeReader(url: string, signal: AbortSignal) {
  let fileSize: number | undefined;
  const pages = new Map<number, Promise<Uint8Array>>();

  async function range(start: number, end: number) {
    signal.throwIfAborted();
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end ||
        end >= MAX_ARCHIVE_BYTES || (fileSize !== undefined && end >= fileSize)) {
      throw new Error("NASA archive contains an invalid NetCDF file offset.");
    }
    const response = await fetch(url, { signal, cache: "no-store", headers: { range: `bytes=${start}-${end}` } });
    const header = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    const total = Number(header?.[3]);
    if (response.status !== 206 || !response.body || !header || Number(header[1]) !== start ||
        Number(header[2]) !== Math.min(end, total - 1) || total > MAX_ARCHIVE_BYTES ||
        (fileSize !== undefined && total !== fileSize)) {
      await response.body?.cancel();
      throw new Error(`NASA Open Data did not supply the requested file range (HTTP ${response.status}).`);
    }
    fileSize = total;
    return response;
  }

  async function read(offset: number, length: number) {
    if (!Number.isSafeInteger(offset) || offset < 0 || length < 1 || length > PAGE_BYTES ||
        (fileSize !== undefined && offset + length > fileSize)) {
      throw new Error("NASA archive contains an invalid NetCDF metadata address.");
    }
    const bytes = new Uint8Array(length);
    let copied = 0;
    while (copied < length) {
      const start = Math.floor((offset + copied) / PAGE_BYTES) * PAGE_BYTES;
      let loaded = pages.get(start);
      if (!loaded) {
        const end = Math.min(start + PAGE_BYTES, fileSize ?? MAX_ARCHIVE_BYTES) - 1;
        loaded = range(start, end).then(async response => new Uint8Array(await response.arrayBuffer()));
        pages.set(start, loaded);
      }
      const page = await loaded;
      const within = offset + copied - start;
      const available = Math.min(page.length - within, length - copied);
      if (available <= 0) throw new Error("NASA archive metadata ended early.");
      bytes.set(page.subarray(within, within + available), copied);
      copied += available;
    }
    return bytes;
  }

  return { read, range };
}

async function chunkValues(
  bytes: Uint8Array<ArrayBuffer>,
  variable: NasaArchiveVariable,
  chunk: NasaArchiveChunk,
) {
  const width = variable.bytesPerValue;
  const count = variable.chunks.reduce((product, length) => product * length, 1);
  const expected = count * width;
  let decoded = bytes;
  if (!(chunk.filterMask & 2)) {
    const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream("deflate"));
    const reader = stream.getReader();
    decoded = new Uint8Array(expected);
    try {
      let offset = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          if (offset !== expected) throw new Error("NASA archive returned an incomplete NetCDF chunk.");
          break;
        }
        if (offset + value.length > expected) throw new Error("NASA archive returned an oversized NetCDF chunk.");
        decoded.set(value, offset);
        offset += value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  if (decoded.length !== expected) throw new Error("NASA archive returned an invalid NetCDF chunk size.");

  const asFloat = width === 4
    ? (data: DataView, offset: number) => data.getFloat32(offset, true)
    : (data: DataView, offset: number) => data.getFloat64(offset, true);
  if (chunk.filterMask & 1) {
    const data = new DataView(decoded.buffer, decoded.byteOffset, decoded.byteLength);
    return (index: number) => asFloat(data, index * width);
  }

  // HDF5 shuffle groups each byte of the floats into its own plane.
  const scratch = new DataView(new ArrayBuffer(width));
  return (index: number) => {
    for (let byte = 0; byte < width; byte += 1) scratch.setUint8(byte, decoded[index + byte * count]);
    return asFloat(scratch, 0);
  };
}

async function readAxis(
  read: ReturnType<typeof rangeReader>["read"],
  variable: NasaArchiveVariable,
) {
  const [chunk] = await nasaArchiveChunks(read, variable);
  const valueAt = await chunkValues(await read(chunk.offset, chunk.size), variable, chunk);
  const values = Array.from({ length: variable.shape[0] }, (_, index) => valueAt(index));
  if (!values.every(Number.isFinite)) throw new Error("NASA archive returned an invalid NetCDF axis.");
  return values;
}

function selectedGridIndices(latitudes: number[], longitudes: number[], location: Cmip6GridLocation) {
  const nearest = (values: number[], target: number) => {
    let selected = 0;
    for (let index = 1; index < values.length; index += 1) {
      // At an exact cell boundary use the higher coordinate, as in NCSS.
      if (Math.abs(values[index] - target) <= Math.abs(values[selected] - target)) selected = index;
    }
    return [selected];
  };
  if (location.mode === "point")
    return { ys: nearest(latitudes, location.latitude!), xs: nearest(longitudes, location.longitude!) };

  const bounds = cmip6GeometryBounds(location.geometry!);
  const overlapping = (values: number[], lower: number, upper: number) =>
    values.flatMap((value, index) => value >= lower - .13 && value <= upper + .13 ? [index] : []);
  const ys = overlapping(latitudes, bounds.south, bounds.north);
  const xs = overlapping(longitudes, bounds.west, bounds.east);
  if (!ys.length || !xs.length) throw new Error("The selected district is outside the NASA archive grid.");
  return { ys, xs };
}

async function readPrecipitation(
  source: ReturnType<typeof rangeReader>,
  variable: NasaArchiveVariable,
  chunks: NasaArchiveChunk[],
  ys: number[],
  xs: number[],
  signal: AbortSignal,
) {
  const yearlyValues = chunks.length * ys.length * xs.length;
  if (yearlyValues > MAX_SUBSET_VALUES) throw new Error("The NASA archive subset exceeds the district extraction size limit.");
  const rates = variable.bytesPerValue === 4 ? new Float32Array(yearlyValues) : new Float64Array(yearlyValues);
  const sorted = chunks.map((chunk, index) => ({ chunk, index })).sort((a, b) => a.chunk.offset - b.chunk.offset);
  const first = sorted[0].chunk;
  const last = sorted.at(-1)!.chunk;
  const response = await source.range(first.offset, last.offset + last.size - 1);
  const stream = response.body!.getReader();
  let position = first.offset;
  let buffered: Uint8Array = new Uint8Array(0);
  let cursor = 0;

  async function advance(length: number, target?: Uint8Array) {
    let copied = 0;
    while (copied < length) {
      if (cursor === buffered.length) {
        const next = await stream.read();
        if (next.done) throw new Error("NASA archive transfer ended before all requested chunks arrived.");
        buffered = next.value;
        cursor = 0;
      }
      const count = Math.min(length - copied, buffered.length - cursor);
      target?.set(buffered.subarray(cursor, cursor + count), copied);
      cursor += count;
      copied += count;
      position += count;
    }
  }

  try {
    const rowWidth = variable.shape[2];
    for (const { chunk, index } of sorted) {
      signal.throwIfAborted();
      if (chunk.offset < position) throw new Error("NASA archive contains overlapping NetCDF chunks.");
      await advance(chunk.offset - position);
      const compressed = new Uint8Array(chunk.size);
      await advance(compressed.length, compressed);
      const valueAt = await chunkValues(compressed, variable, chunk);
      let output = index * ys.length * xs.length;
      for (const y of ys) for (const x of xs) rates[output++] = valueAt(y * rowWidth + x);
    }
  } finally {
    await stream.cancel().catch(() => undefined);
    stream.releaseLock();
  }
  return rates;
}

export async function retrieveCmip6ArchiveSubset(
  sourceFileUrl: string, year: number, location: Cmip6GridLocation, signal: AbortSignal, spatialDate?: string,
) {
  const url = new URL(sourceFileUrl);
  if (url.origin !== CMIP6_PUBLIC_ARCHIVE || !url.pathname.startsWith("/NEX-GDDP-CMIP6/") ||
      !url.pathname.endsWith(".nc")) throw new Error("The NASA archive URL is invalid.");
  const source = rangeReader(url.href, signal);
  const { time, lat, lon, pr } = await nasaArchiveVariables(source.read);
  const [timeValues, latitudes, eastLongitudes, chunks] = await Promise.all([
    readAxis(source.read, time), readAxis(source.read, lat), readAxis(source.read, lon), nasaArchiveChunks(source.read, pr),
  ]);
  const longitudes = eastLongitudes.map(value => value > 180 ? value - 360 : value);
  const { ys, xs } = selectedGridIndices(latitudes, longitudes, location);
  const timeUnits = String(time.attributes.get("units") ?? "");
  const calendar = String(time.attributes.get("calendar") ?? "standard");
  const { dates } = cmip6NetcdfTimeDates(timeValues, timeUnits, calendar);
  if (!dates.every(date => Number(date.slice(0, 4)) === year))
    throw new Error("NASA archive timestamps do not match the requested projection year.");
  const dateIndex = spatialDate ? dates.indexOf(spatialDate) : undefined;
  if (dateIndex === -1) throw new Error(`NASA's ${calendar} model calendar has no native value for ${spatialDate}.`);

  const selectedTimes = dateIndex === undefined ? timeValues : [timeValues[dateIndex]];
  const selectedChunks = dateIndex === undefined ? chunks : [chunks[dateIndex]];
  const rates = await readPrecipitation(source, pr, selectedChunks, ys, xs, signal);
  return summarizeCmip6Grid({
    timeValues: selectedTimes, timeUnits, calendar,
    latitudes: ys.map(index => latitudes[index]), longitudes: xs.map(index => longitudes[index]),
    sourceUnits: String(pr.attributes.get("units") ?? ""),
    scaleFactor: Number(pr.attributes.get("scale_factor") ?? 1),
    addOffset: Number(pr.attributes.get("add_offset") ?? 0),
    missingValues: ["_FillValue", "missing_value"].map(name => Number(pr.attributes.get(name))).filter(Number.isFinite),
    readRate: (t, y, x) => rates[(t * ys.length + y) * xs.length + x],
  }, location, spatialDate);
}
