import React from "react";
import type { EquityPoint } from "@/lib/analytics/engine";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";

export function CumulativeRChart({
  points,
  title = "Cumulative R",
  maxDrawdownR,
}: {
  points: EquityPoint[];
  title?: string;
  maxDrawdownR?: number;
}) {
  if (points.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[var(--text)]">{title}</span>
          <span className="text-[var(--muted)] tabular">0.00R</span>
        </div>
        <div className="h-36 flex items-center justify-center border border-dashed border-[var(--border)] rounded-[4px] text-[var(--muted)]">
          No closed trades yet to plot cumulative R.
        </div>
      </div>
    );
  }

  const vals = [0, ...points.map((p) => p.cumulativeR)];
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(1, maxVal - minVal);

  const width = 480;
  const height = 160;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yFor = (val: number) =>
    padTop + ((maxVal - val) / span) * plotH;

  const zeroY = yFor(0);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (i / (points.length - 1)) * plotW;
    const y = yFor(pt.cumulativeR);
    return { x, y, pt };
  });

  const polylinePoints = [
    `${padLeft},${zeroY.toFixed(1)}`,
    ...coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`),
  ].join(" ");

  const finalR = points[points.length - 1].cumulativeR;

  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[var(--text)]">{title}</span>
        <div className="flex items-center gap-3 tabular">
          {maxDrawdownR !== undefined && (
            <span className="text-[var(--muted)]">
              Max DD:{" "}
              <strong className={rTextClass(maxDrawdownR)}>
                {maxDrawdownR < 0 ? `${maxDrawdownR.toFixed(2)}R` : "0.00R"}
              </strong>
            </span>
          )}
          <span className={`font-semibold ${rTextClass(finalR)}`}>
            {formatSignedR(finalR)}
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-40">
        {/* Zero line */}
        <line
          x1={padLeft}
          y1={zeroY}
          x2={width - padRight}
          y2={zeroY}
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeDasharray="3 3"
        />
        {/* Top / Bottom reference lines */}
        <line
          x1={padLeft}
          y1={padTop}
          x2={width - padRight}
          y2={padTop}
          stroke="currentColor"
          strokeOpacity="0.08"
        />
        <line
          x1={padLeft}
          y1={height - padBottom}
          x2={width - padRight}
          y2={height - padBottom}
          stroke="currentColor"
          strokeOpacity="0.08"
        />

        <text
          x="4"
          y={padTop + 4}
          fill="currentColor"
          opacity="0.65"
          fontSize="12"
        >
          {formatSignedR(maxVal)}
        </text>
        <text
          x="4"
          y={zeroY + 4}
          fill="currentColor"
          opacity="0.7"
          fontSize="12"
        >
          0R
        </text>
        {minVal < 0 && (
          <text
            x="4"
            y={height - padBottom + 4}
            fill="currentColor"
            opacity="0.65"
            fontSize="12"
          >
            {formatSignedR(minVal)}
          </text>
        )}

        <polyline
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.2"
          points={polylinePoints}
        />

        {coords.map((c) => (
          <circle
            key={c.pt.index}
            cx={c.x}
            cy={c.y}
            r="2.8"
            fill="var(--accent)"
          >
            <title>
              #{c.pt.index} {c.pt.asset} ({c.pt.date}): {formatSignedR(c.pt.tradeR)} →{" "}
              {formatSignedR(c.pt.cumulativeR)}
            </title>
          </circle>
        ))}
      </svg>

      <div className="flex items-center justify-between text-[11px] text-[var(--muted)] tabular pt-1 border-t border-[var(--border-soft)]">
        <span>{points[0].date}</span>
        <span>{points.length} closed trades</span>
        <span>{points[points.length - 1].date}</span>
      </div>
    </div>
  );
}
