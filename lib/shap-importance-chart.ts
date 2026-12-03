export function shapImportanceAxis(maximum: number) {
  if (maximum <= 0 || !Number.isFinite(maximum)) return { maximum: 1, ticks: [0, .25, .5, .75, 1] };

  const targetStep = maximum / 4;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  if (magnitude === 0) return { maximum, ticks: [0, maximum] };
  const roundedStep = [1, 2, 2.5, 5, 10].find(step => step * magnitude >= targetStep) ?? 10;
  const step = roundedStep * magnitude;
  const intervals = Math.ceil(maximum / step);
  return {
    maximum: intervals * step,
    ticks: Array.from({ length: intervals + 1 }, (_, index) => index * step),
  };
}
