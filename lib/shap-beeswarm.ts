export const SHAP_FEATURE_COLORS = [
  "#008bf5", "#2478ed", "#4564e4", "#654ed5", "#863ac4",
  "#a629ad", "#c21a94", "#db0f79", "#f20660", "#ff0051",
];

export type ShapSample = { impact: number; depth: number };

export function signedShapAxis(minimum: number, maximum: number) {
  const low = Math.min(0, minimum), high = Math.max(0, maximum);
  const span = high - low;
  if (!Number.isFinite(span) || span === 0) return { low: -1, high: 1, ticks: [-1, -.5, 0, .5, 1] };
  const target = span / 6;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  if (!magnitude) return { low, high, ticks: Array.from(new Set([low, 0, high])) };
  const step = ([1, 2, 2.5, 5, 10].find(value => value * magnitude >= target) ?? 10) * magnitude;
  const first = Math.floor(low / step), last = Math.ceil(high / step);
  return {
    low: first * step,
    high: last * step,
    ticks: Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step),
  };
}

export function layoutShapSwarm(samples: ShapSample[], xForImpact: (impact: number) => number, rowHeight: number) {
  if (!samples.length) return [];
  const depths = samples.map(sample => sample.depth).sort((a, b) => a - b);
  const q05 = depths[Math.floor(.05 * (depths.length - 1))];
  const q95 = depths[Math.floor(.95 * (depths.length - 1))];
  const low = q05 < q95 ? q05 : depths[0];
  const high = q05 < q95 ? q95 : depths.at(-1)!;
  const binCounts = new Map<number, number>();
  const nodes = samples.map(sample => {
    const x = xForImpact(sample.impact);
    const bin = Math.floor(x / 6);
    const stack = binCounts.get(bin) ?? 0;
    binCounts.set(bin, stack + 1);
    const fraction = high > low ? Math.min(1, Math.max(0, (sample.depth - low) / (high - low))) : 0;
    return { x, stack, color: Math.round(fraction * (SHAP_FEATURE_COLORS.length - 1)) };
  });
  const maxCount = Math.max(...binCounts.values());
  const step = Math.min(4.4, (rowHeight - 12) / maxCount);
  return nodes.map(({ x, stack, color }) => ({
    x, color, offset: Math.ceil(stack / 2) * (stack % 2 ? -step : step),
  }));
}
