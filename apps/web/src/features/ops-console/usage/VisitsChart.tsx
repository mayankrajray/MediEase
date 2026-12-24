"use client";

import { BarController, BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip } from "chart.js";
import { useEffect, useRef } from "react";

import { useIsDark } from "@/features/theme/useTheme";

/**
 * M10-P2c (issue #102): *Visits by week across clinics*, the mockup's grouped bar chart, drawn
 * with Chart.js as the mockup draws it (developer, 24 Dec 2026): one colour per clinic, rounded
 * bars, the legend below with round markers, horizontal grid lines only. Only the pieces a bar
 * chart needs are registered, and only the Clinic usage page loads this. Colours are read from the
 * theme, so the chart is redrawn when the theme changes. The numbers are also in a visually hidden
 * table for screen readers.
 */
Chart.register(BarController, BarElement, CategoryScale, LinearScale, Legend, Tooltip);

export interface Series {
  readonly name: string;
  readonly values: readonly number[];
}

// The mockup's four colours (#0F766E, #2A9D8F, #64B6AC, #172B35); the first and last follow the
// theme (brand-700, ink) so they hold in dark mode. More clinics cycle through softer tones.
const COLOURS = ["--color-brand-700", "#2a9d8f", "#64b6ac", "--color-slate-900", "--color-brand-200", "--color-slate-500"] as const;

function colour(value: string, styles: CSSStyleDeclaration): string {
  return value.startsWith("--") ? styles.getPropertyValue(value).trim() || "#0f766e" : value;
}

/** Round the axis up to a tidy figure: 1, 2 or 5 times a power of ten. */
export function niceMax(max: number): number {
  if (max <= 0) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((m) => m * power >= max) ?? 10;
  return step * power;
}

export function VisitsChart({ weeks, series, caption }: { weeks: readonly string[]; series: readonly Series[]; caption: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = useIsDark();
  // The figures, not the arrays: the parent builds new arrays on each render.
  const data = JSON.stringify({ weeks, series });

  useEffect(() => {
    const element = canvas.current;
    // No canvas drawing outside a browser (unit tests run in jsdom).
    if (element === null || element.getContext("2d") === null) return;
    const styles = getComputedStyle(document.documentElement);
    const muted = colour("--color-slate-600", styles);
    const subtle = colour("--color-slate-500", styles);
    const grid = colour("--color-line", styles);
    const { weeks: labels, series: sets } = JSON.parse(data) as { weeks: string[]; series: Series[] };
    const font = { family: "Manrope, system-ui, sans-serif", size: 12 };
    const chart = new Chart(element, {
      type: "bar",
      data: {
        labels,
        datasets: sets.map((s, i) => ({
          label: s.name,
          data: [...s.values],
          backgroundColor: colour(COLOURS[i % COLOURS.length] ?? COLOURS[0], styles),
          borderRadius: 6,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "bottom",
            labels: { color: muted, font: { ...font, weight: 600 }, boxWidth: 12, usePointStyle: true },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: muted, font } },
          y: { beginAtZero: true, grid: { color: grid }, ticks: { color: subtle, font } },
        },
      },
    });
    return () => chart.destroy();
  }, [data, dark]);

  return (
    <figure>
      <div className="relative h-72 w-full">
        <canvas ref={canvas} aria-hidden="true" />
      </div>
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
