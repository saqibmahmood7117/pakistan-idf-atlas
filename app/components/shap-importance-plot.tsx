"use client";

import { useState } from "react";
import { shapImportanceAxis } from "../../lib/shap-importance-chart";
import IdfChartDownload from "./idf-chart-download";

type ImportanceRow = { source: string; label: string; rank: number; meanAbsoluteShap: number };
type PlotProps = {
  rows: ImportanceRow[];
  reference: string;
  validationLabel: string;
  onSave: (blob: Blob, name: string) => void;
};

const title = "SHAP feature importance";
const axisLabel = "Mean absolute SHAP (mm)";
const svgId = "shap-feature-importance-plot";
const width = 820;
const plotLeft = 175;
const plotRight = width - 86;
const plotTop = 92;
const rowHeight = 44;
const number = new Intl.NumberFormat("en", { maximumSignificantDigits: 4 });

export default function ShapImportancePlot({ rows, reference, validationLabel, onSave }: PlotProps) {
  const [activeSource, setActiveSource] = useState<string | null>(null);
  if (!rows.length) return null;

  const axis = shapImportanceAxis(Math.max(...rows.map(row => row.meanAbsoluteShap)));
  const plotBottom = plotTop + rowHeight * rows.length;
  const height = plotBottom + 64;
  const x = (value: number) => plotLeft + value / axis.maximum * (plotRight - plotLeft);
  const totalImportance = rows.reduce((sum, row) => sum + row.meanAbsoluteShap, 0);
  const leading = rows.filter(row => row.rank === 1);
  const activeRow = rows.find(row => row.source === activeSource);
  const share = (value: number) => `${(100 * value / totalImportance).toFixed(1)}% of the total absolute importance`;
  const caption = !totalImportance
    ? "Every product has a mean absolute SHAP value of zero for this model and validation period."
    : leading.length === 1
      ? `${leading[0].label} ranks first at ${number.format(leading[0].meanAbsoluteShap)} mm, ${share(leading[0].meanAbsoluteShap)}.`
      : `${leading.length} products share rank 1 at ${number.format(leading[0].meanAbsoluteShap)} mm each.`;

  return (
    <figure className="shap-importance-figure">
      <div className="shap-importance-toolbar">
        <IdfChartDownload svgId={svgId} fileStem="SHAP-feature-importance" title={title} onSave={onSave} />
      </div>
      <div className="shap-importance-viewport" role="region" aria-label={title} tabIndex={0}>
        <svg id={svgId} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${width} ${height}`}
          role="img" aria-labelledby={`${svgId}-title ${svgId}-description`}>
          <title id={`${svgId}-title`}>{title}</title>
          <desc id={`${svgId}-description`}>
            Horizontal bars rank daily precipitation sources by mean absolute SHAP in millimetres.
            {rows.map(row => ` Rank ${row.rank}, ${row.label}, ${number.format(row.meanAbsoluteShap)} mm.`).join("")}
          </desc>
          <rect width={width} height={height} fill="#fff" />
          <g fontFamily="Arial, sans-serif" fill="#15364b">
            <text x={24} y={33} fontSize={24} fontWeight={700}>{title}</text>
            <text x={24} y={54} fontSize={13} fill="#456370">{validationLabel}</text>
            <text x={24} y={73} fontSize={13} fill="#456370">{reference}</text>
            {axis.ticks.map(value => (
              <g key={value}>
                <line x1={x(value)} x2={x(value)} y1={plotTop} y2={plotBottom}
                  stroke={value === 0 ? "#5c7784" : "#dce8e9"} />
                <text x={x(value)} y={plotBottom + 23} textAnchor="middle" fontSize={13} fill="#456370">
                  {number.format(value)}
                </text>
              </g>
            ))}
            {rows.map((row, index) => {
              const center = plotTop + rowHeight * (index + .5);
              const endpoint = x(row.meanAbsoluteShap);
              const active = row.source === activeSource;
              return (
                <g key={row.source} className="shap-importance-mark" tabIndex={0}
                  aria-label={`Rank ${row.rank}, ${row.label}, ${number.format(row.meanAbsoluteShap)} millimetres`}
                  onPointerEnter={() => setActiveSource(row.source)} onPointerLeave={() => setActiveSource(null)}
                  onFocus={() => setActiveSource(row.source)} onBlur={() => setActiveSource(null)}>
                  <rect x={20} y={center - 19} width={width - 40} height={38} rx={5}
                    fill={active ? "#e9f5f3" : "none"} pointerEvents="all" data-chart-transient />
                  <text x={plotLeft - 12} y={center + 5} textAnchor="end" fontSize={15} fontWeight={600}>{row.label}</text>
                  {row.meanAbsoluteShap > 0
                    ? <rect x={plotLeft} y={center - 13} width={endpoint - plotLeft} height={26} rx={3}
                        fill={row.rank === 1 ? "#096d66" : "#277f86"} />
                    : <circle cx={plotLeft} cy={center} r={3} fill="#456370" />}
                  <text x={endpoint + 10} y={center + 5} fontSize={14} fontWeight={700}>
                    {number.format(row.meanAbsoluteShap)}
                  </text>
                </g>
              );
            })}
            <line x1={plotLeft} x2={plotRight} y1={plotBottom} y2={plotBottom} stroke="#5c7784" />
            <text x={(plotLeft + plotRight) / 2} y={plotBottom + 48} textAnchor="middle" fontSize={15} fontWeight={600}>
              {axisLabel}
            </text>
          </g>
        </svg>
      </div>
      <figcaption>{caption}</figcaption>
      {activeRow && <p className="shap-importance-readout" role="status">
        Rank {activeRow.rank} · {activeRow.label} · {number.format(activeRow.meanAbsoluteShap)} mm
        {totalImportance > 0 && ` · ${share(activeRow.meanAbsoluteShap)}`}
      </p>}
    </figure>
  );
}
