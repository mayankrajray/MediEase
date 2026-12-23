"use client";

/**
 * M10-P2c (issue #102): *Visits by week across clinics*, the mockup's grouped bar chart, drawn as
 * SVG here rather than with Chart.js: no new dependency for one chart, the theme tokens keep it
 * right in dark mode, and the numbers are in the page for screen readers (a table, visually
 * hidden). Bars are grouped by week, one colour per clinic, with a legend below.
 */

export interface Series {
  readonly name: string;
  readonly values: readonly number[];
}

// The mockup's teal family, as theme colours: brand-700, two lighter teals, then ink; more clinics
// cycle through softer tones.
const COLOURS = [
  "var(--color-brand-700)",
  "#2a9d8f",
  "#64b6ac",
  "var(--color-slate-900)",
  "var(--color-brand-200)",
  "var(--color-slate-500)",
] as const;
export const colourOf = (i: number): string => COLOURS[i % COLOURS.length] ?? COLOURS[0];

const HEIGHT = 288;
const PAD = { top: 12, right: 12, bottom: 28, left: 36 } as const;

/** Round the axis up to a tidy figure: 1, 2 or 5 times a power of ten. */
export function niceMax(max: number): number {
  if (max <= 0) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((m) => m * power >= max) ?? 10;
  return step * power;
}

export function VisitsChart({ weeks, series, caption }: { weeks: readonly string[]; series: readonly Series[]; caption: string }) {
  const width = 960;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const group = weeks.length > 0 ? plotW / weeks.length : plotW;
  const inner = group * 0.72;
  const bar = series.length > 0 ? Math.min(28, inner / series.length) : 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;

  return (
    <figure className="space-y-3">
      <div className="relative h-72 w-full">
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--color-slate-500)">
                {t}
              </text>
            </g>
          ))}
          {weeks.map((week, w) => {
            const left = PAD.left + w * group + (group - bar * series.length) / 2;
            return (
              <g key={week}>
                {series.map((s, i) => {
                  const value = s.values[w] ?? 0;
                  const top = y(value);
                  return (
                    <rect
                      key={s.name}
                      x={left + i * bar + 1}
                      y={top}
                      width={Math.max(bar - 2, 1)}
                      height={Math.max(PAD.top + plotH - top, 0)}
                      rx={Math.min(6, bar / 3)}
                      fill={colourOf(i)}
                    >
                      <title>{`${s.name}, ${week}: ${value} visits`}</title>
                    </rect>
                  );
                })}
                <text x={PAD.left + w * group + group / 2} y={HEIGHT - 8} textAnchor="middle" fontSize={12} fill="var(--color-slate-600)">
                  {week}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5" aria-label="Clinics in the chart">
        {series.map((s, i) => (
          <li key={s.name} className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: colourOf(i) }} />
            {s.name}
          </li>
        ))}
      </ul>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Clinic</th>
            {weeks.map((week) => (
              <th key={week} scope="col">
                {week}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.name}>
              <th scope="row">{s.name}</th>
              {weeks.map((week, w) => (
                <td key={week}>{s.values[w] ?? 0}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
