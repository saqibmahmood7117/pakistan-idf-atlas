export type Axis = "latitude" | "longitude";

export function formatDms(value: string, axis: Axis): string {
  const n = Number(value);
  const lat = axis === "latitude";
  if (!value.trim() || !Number.isFinite(n) || Math.abs(n) > (lat ? 90 : 180)) return "";
  // Round before splitting so 59.99999 seconds carries into the next minute.
  const ticks = Math.round(Math.abs(n) * 36000000);
  const hemisphere = lat ? (n < 0 ? "S" : "N") : (n < 0 ? "W" : "E");
  return `${Math.floor(ticks / 36000000)}° ${Math.floor(ticks / 600000) % 60}′ ${(ticks % 600000) / 10000}″ ${hemisphere}`;
}

export function parseDms(text: string, axis: Axis): string {
  const m = text.trim().match(/^(\d{1,3})(?:\s*°\s*|\s+)(\d{1,2})(?:\s*['′]\s*|\s+)(\d{1,2}(?:\.\d+)?)\s*["″]?\s*([NSEW])?$/i);
  if (!m) return "";
  const lat = axis === "latitude";
  const direction = m[4]?.toUpperCase() ?? (lat ? "N" : "E");
  const minutes = Number(m[2]), seconds = Number(m[3]);
  const degrees = Number(m[1]) + minutes / 60 + seconds / 3600;
  if (!(lat ? "NS" : "EW").includes(direction) || minutes >= 60 || seconds >= 60 || degrees > (lat ? 90 : 180)) return "";
  return String(Number((degrees * ("SW".includes(direction) ? -1 : 1)).toFixed(9)));
}
