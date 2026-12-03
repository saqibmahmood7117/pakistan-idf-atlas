"use client";

import { useMemo } from "react";
import { SOURCE_META } from "../../lib/idf-data";
import { rankPrecipitationSources, type PrecipitationComparison } from "../../lib/precipitation-source-comparison";
import { layoutShapSwarm, SHAP_FEATURE_COLORS, signedShapAxis } from "../../lib/shap-beeswarm";
import IdfChartDownload from "./idf-chart-download";

const title = "SHAP summary beeswarm";
const svgId = "shap-source-beeswarm";
const W = 940, left = 172, right = 810, top = 102, rowHeight = 63;
const values = new Intl.NumberFormat("en", { maximumSignificantDigits: 4 });

export default function ShapBeeswarmPlot({ result, reference, onSave }: {
  result: PrecipitationComparison;
  reference: string;
  onSave: (blob: Blob, name: string) => void;
}) {
  const plot = useMemo(() => {
    let minimum = 0, maximum = 0;
    for (const day of result.events) {
      minimum = Math.min(minimum, ...day.shapMm);
      maximum = Math.max(maximum, ...day.shapMm);
    }
    const axis = signedShapAxis(minimum, maximum);
    const x = (value: number) => left + (value - axis.low) * (right - left) / (axis.high - axis.low);
    const indexes = new Map(result.scores.map((row, index) => [row.source, index]));
    const rows = rankPrecipitationSources(result.scores).map((row, index) => {
      const sourceIndex = indexes.get(row.source)!;
      const center = top + rowHeight * (index + .5);
      const samples = result.events.map(event => ({
        impact: event.shapMm[sourceIndex], depth: event.sourceMm[sourceIndex],
      }));
      const paths = SHAP_FEATURE_COLORS.map((): string[] => []);
      // Batch equal-colour marks into paths so a full daily validation record stays responsive.
      for (const dot of layoutShapSwarm(samples, x, rowHeight)) {
        paths[dot.color].push(`M${dot.x.toFixed(1)},${(center + dot.offset).toFixed(1)}h.01`);
      }
      return { ...row, center, paths: paths.map(parts => parts.join("")) };
    });
    return { rows, ticks: axis.ticks.map(value => ({ value, x: x(value) })) };
  }, [result]);

  const bottom = top + plot.rows.length * rowHeight;
  const H = bottom + 70;
  const validationLabel = `${result.validationDays.toLocaleString()} shared validation days · ${result.validationStart} to ${result.validationEnd}`;
  return (
    <figure className="shap-importance-figure">
      <div className="shap-importance-toolbar">
        <IdfChartDownload svgId={svgId} fileStem="SHAP-summary-beeswarm" title={title} onSave={onSave} />
      </div>
      <div className="shap-importance-viewport" role="region" aria-label={title} tabIndex={0}>
        <svg id={svgId} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${W} ${H}`}
          role="img" aria-labelledby={`${svgId}-title ${svgId}-description`}>
          <title id={`${svgId}-title`}>{title}</title>
          <desc id={`${svgId}-description`}>Source rows in mean absolute SHAP rank order. A dot shows the signed effect on predicted rainfall for one validation day. Blue is lower source rainfall and pink is higher source rainfall.</desc>
          <defs>
            <linearGradient id="shap-precipitation-color" x1="0%" y1="100%" x2="0%" y2="0%">
              {SHAP_FEATURE_COLORS.map((color, index) => (
                <stop key={color} offset={`${100 * index / (SHAP_FEATURE_COLORS.length - 1)}%`} stopColor={color} />
              ))}
            </linearGradient>
          </defs>
          <rect width={W} height={H} fill="white" />
          <g fontFamily="Arial, sans-serif" fill="#15364b">
            <text x={24} y={34} fontSize={25} fontWeight={700}>{title}</text>
            <text x={24} y={56} fontSize={13} fill="#456370">{validationLabel}</text>
            <text x={24} y={75} fontSize={13} fill="#456370">{reference}</text>
            {plot.ticks.map(({ value, x }) => (
              <g key={value}>
                <line x1={x} x2={x} y1={top} y2={bottom}
                  stroke={value === 0 ? "#78909c" : "#dce6e9"} strokeWidth={value === 0 ? 2 : 1} />
                <text x={x} y={bottom + 23} textAnchor="middle" fontSize={13} fill="#456370">{values.format(value)}</text>
              </g>
            ))}
            {plot.rows.map(row => (
              <g key={row.source}>
                <title>{`${SOURCE_META[row.source].short} · rank ${row.rank} · mean absolute SHAP ${values.format(row.meanAbsoluteShap)} mm`}</title>
                <line x1={left} x2={right} y1={row.center} y2={row.center} stroke="#e3eaec" />
                <text x={left - 13} y={row.center + 5} fontSize={16} fontWeight={600} textAnchor="end">
                  {SOURCE_META[row.source].short}
                </text>
                {row.paths.map((path, index) => path && (
                  <path key={index} d={path} fill="none" stroke={SHAP_FEATURE_COLORS[index]}
                    strokeWidth={5.4} strokeLinecap="round" strokeOpacity={.88} />
                ))}
              </g>
            ))}
            <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="#78909c" />
            <text x={(left + right) / 2} y={bottom + 50} textAnchor="middle" fontSize={16} fontWeight={700}>
              SHAP value (impact on predicted rainfall, mm)
            </text>
            <rect x={844} y={top + 9} width={9} height={bottom - top - 18} rx={3} fill="url(#shap-precipitation-color)" />
            <text x={860} y={top + 15} fontSize={13}>High</text>
            <text x={860} y={bottom - 9} fontSize={13}>Low</text>
            <text x={904} y={(top + bottom) / 2} transform={`rotate(-90 904 ${(top + bottom) / 2})`}
              textAnchor="middle" fontSize={14} fontWeight={600}>Source rainfall</text>
          </g>
        </svg>
      </div>
      <figcaption>Each dot is one validation day. Values to the left of zero lower the model estimate and values to the right raise it. Colour shows low to high daily rainfall within each source. Vertical stacking separates nearby values.</figcaption>
    </figure>
  );
}
