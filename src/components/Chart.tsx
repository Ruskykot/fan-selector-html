import { useId, type ReactNode } from "react";
import { fitCurve } from "../core/engine";
import { polyval } from "../core/polyfit";
import type { ResultItem } from "../core/types";

/** SVG-порт chart.py: оси, сетка, кривые P(Q), сеть k·Q², рабочая точка, легенда. */
interface ChartProps {
  qReq: number;
  pReq: number;
  /** Результаты одного режима (дроссель — или ЧРП в одиночном режиме ЧРП). */
  results: ResultItem[];
  /** Режим сравнения: результаты ЧРП; для каждой модели дроссель (сплошная) + ЧРП (пунктир). */
  vfdResults?: ResultItem[];
  compare?: boolean;
  /** Одиночный ЧРП: рисовать приведённую кривую лучшего вентилятора при частоте f. */
  reduced?: boolean;
  title: string;
}

const PASSED_COLORS = ["#1e78dc", "#dc5a1e", "#28a050", "#8c46be"];
const COMPARE_COLORS = [
  "#1e78dc", "#dc5a1e", "#28a050", "#8c46be", "#c81e78", "#009696", "#b48c00", "#5a5ad2",
  "#963c3c", "#3ca03c", "#c87800", "#505050",
];
const REDUCED_COLOR = "#1e78dc";

const W = 1000;
const H = 620;
const ML = 90;
const MR = 20;
const MT = 20;
const MB = 70;
const PLOT_W = W - ML - MR;
const PLOT_H = H - MT - MB;

/** «Красивый» шаг (кратный 500) и округлённый вверх максимум оси (chart.py: _nice_scale). */
function niceScale(maxVal: number): { step: number; max: number } {
  if (maxVal <= 0) return { step: 500, max: 500 };
  for (const step of [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000]) {
    if (maxVal / step <= 12) return { step, max: step * Math.ceil(maxVal / step) };
  }
  const step = 500000;
  return { step, max: step * Math.ceil(maxVal / step) };
}

function linspace(a: number, b: number, n: number): number[] {
  if (n === 1) return [a];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

interface Curve {
  q: number[];
  p: number[];
}

/** Номинальная кривая P(Q) через МНК-полином (chart.py: _nominal_curve). */
function nominalCurve(r: ResultItem | null | undefined): Curve | null {
  if (!r) return null;
  const qp = r.curve?.q_points ?? [];
  const pp = r.curve?.p_points ?? [];
  if (qp.length < 2 || pp.length < 2) return null;
  const poly = fitCurve(qp, pp, 6);
  const q = linspace(Math.min(...qp), Math.max(...qp), 200);
  return { q, p: q.map((x) => polyval(poly, x)) };
}

/** Приведённая (ЧРП) кривая при частоте f: q_red = f_rel·q, p_red = f_rel²·P_nom(q) (chart.py: _reduced_curve). */
function reducedCurve(r: ResultItem | null | undefined): Curve | null {
  if (!r || r.f_hz === null || r.f_hz === undefined) return null;
  const qp = r.curve?.q_points ?? [];
  const pp = r.curve?.p_points ?? [];
  if (qp.length < 2 || pp.length < 2) return null;
  const fRel = r.f_hz / 50;
  if (!(fRel > 0)) return null;
  const poly = fitCurve(qp, pp, 6);
  const qBase = linspace(Math.min(...qp), Math.max(...qp), 220);
  return { q: qBase.map((x) => x * fRel), p: qBase.map((x) => fRel * fRel * polyval(poly, x)) };
}

interface LegendItem {
  color: string;
  dash: boolean;
  label: string;
}

export default function Chart({ qReq, pReq, results, vfdResults, compare, reduced, title }: ChartProps) {
  const clipId = useId();
  const list = results ?? [];
  const vfds = vfdResults ?? [];

  // --- кривые -------------------------------------------------------------
  const nominal = list.map((r) => nominalCurve(r));
  const reducedAll = vfds.map((r) => reducedCurve(r));
  const bestReduced = reduced ? reducedCurve(list.find((r) => r.passed && r.f_hz) ?? null) : null;

  // --- диапазоны осей (сырые, с запасом) -----------------------------------
  let rawXMax = qReq;
  let rawYMax = pReq;
  for (const c of nominal) {
    if (c) {
      rawXMax = Math.max(rawXMax, ...c.q);
      rawYMax = Math.max(rawYMax, ...c.p);
    }
  }
  if (compare) {
    for (const c of reducedAll) {
      if (c) {
        rawXMax = Math.max(rawXMax, ...c.q);
        rawYMax = Math.max(rawYMax, ...c.p);
      }
    }
  }
  const { step: xStep, max: xMax } = niceScale(rawXMax * 1.05);
  const { step: yStep, max: yMax } = niceScale(rawYMax * 1.1);
  const px = (q: number) => ML + (q / xMax) * PLOT_W;
  const py = (p: number) => MT + (1 - p / yMax) * PLOT_H;
  const pts = (c: Curve) => c.q.map((q, i) => `${px(q).toFixed(1)},${py(c.p[i]).toFixed(1)}`).join(" ");

  // кривая сети P = k·Q²
  const k = qReq > 0 ? pReq / (qReq * qReq) : 0;
  const netPts = linspace(0, xMax, 100)
    .map((q) => `${px(q).toFixed(1)},${py(k * q * q).toFixed(1)}`)
    .join(" ");

  const xTicks: number[] = [];
  for (let v = 0; v <= xMax + 1e-9; v += xStep) xTicks.push(v);
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax + 1e-9; v += yStep) yTicks.push(v);

  // --- легенда и элементы кривых -----------------------------------------
  const legend: LegendItem[] = [];
  const curves: ReactNode[] = [];
  if (!compare) {
    list.forEach((r, i) => {
      const c = nominal[i];
      if (!c) return;
      if (r.passed) {
        const color = PASSED_COLORS[legend.length % PASSED_COLORS.length];
        legend.push({ color, dash: false, label: r.model });
        curves.push(<polyline key={r.model} points={pts(c)} fill="none" stroke={color} strokeWidth={2} />);
      } else {
        curves.push(
          <polyline key={r.model} points={pts(c)} fill="none" stroke="#c8c8c8" strokeWidth={1.5} strokeDasharray="4 4" />,
        );
      }
    });
    if (reduced && bestReduced) {
      legend.push({ color: REDUCED_COLOR, dash: true, label: "приведённая кривая при f (лучший ЧРП)" });
      curves.push(
        <polyline key="__reduced" points={pts(bestReduced)} fill="none" stroke={REDUCED_COLOR} strokeWidth={1.5} strokeDasharray="5 4" />,
      );
    }
  } else {
    // модели, прошедшие хотя бы в одном режиме: сначала дроссель, затем только ЧРП
    const tMap = new Map(list.map((r) => [r.model, r]));
    const vMap = new Map(vfds.map((r) => [r.model, r]));
    const seen = new Set<string>();
    const models: string[] = [];
    for (const r of list) if (r.passed && !seen.has(r.model)) { seen.add(r.model); models.push(r.model); }
    for (const r of vfds) if (r.passed && !seen.has(r.model)) { seen.add(r.model); models.push(r.model); }
    models.forEach((m, idx) => {
      const color = COMPARE_COLORS[idx % COMPARE_COLORS.length];
      const tCurve = nominalCurve(tMap.get(m));
      const vCurve = reducedCurve(vMap.get(m));
      if (tCurve) {
        legend.push({ color, dash: false, label: `${m} (дроссель)` });
        curves.push(<polyline key={m + "|t"} points={pts(tCurve)} fill="none" stroke={color} strokeWidth={2} />);
      }
      if (vCurve) {
        const masked: Curve = { q: [], p: [] };
        vCurve.q.forEach((q, i) => {
          if (q <= xMax) {
            masked.q.push(q);
            masked.p.push(vCurve.p[i]);
          }
        });
        if (masked.q.length >= 2) {
          legend.push({ color, dash: true, label: `${m} (ЧРП)` });
          curves.push(<polyline key={m + "|v"} points={pts(masked)} fill="none" stroke={color} strokeWidth={2} strokeDasharray="5 4" />);
        }
      }
    });
  }

  return (
    <div className="fs-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="fs-chart" role="img" aria-label={title}>
        <defs>
          <clipPath id={clipId}>
            <rect x={ML} y={MT} width={PLOT_W} height={PLOT_H} />
          </clipPath>
        </defs>
        <rect x={0} y={0} width={W} height={H} fill="#fff" />
        {xTicks.map((v) => (
          <g key={"x" + v}>
            <line x1={px(v)} y1={MT} x2={px(v)} y2={MT + PLOT_H} stroke="#e9e9e9" />
            <line x1={px(v)} y1={MT + PLOT_H} x2={px(v)} y2={MT + PLOT_H + 4} stroke="#3c3c3c" />
            <text x={px(v) - 18} y={MT + PLOT_H + 18} fontSize={13} fill="#282828">{v.toFixed(0)}</text>
          </g>
        ))}
        {yTicks.map((v) => (
          <g key={"y" + v}>
            <line x1={ML} y1={py(v)} x2={ML + PLOT_W} y2={py(v)} stroke="#e9e9e9" />
            <line x1={ML - 4} y1={py(v)} x2={ML} y2={py(v)} stroke="#3c3c3c" />
            <text x={6} y={py(v) + 4} fontSize={13} fill="#282828">{v.toFixed(0)}</text>
          </g>
        ))}
        <line x1={ML} y1={MT} x2={ML} y2={MT + PLOT_H} stroke="#3c3c3c" strokeWidth={2} />
        <line x1={ML} y1={MT + PLOT_H} x2={ML + PLOT_W} y2={MT + PLOT_H} stroke="#3c3c3c" strokeWidth={2} />
        <text x={ML + PLOT_W / 2 - 40} y={H - MB + 50} fontSize={15} fill="#000">Q, м³/ч</text>
        <text x={ML + 4} y={14} fontSize={15} fill="#000">P, Па</text>

        <g clipPath={`url(#${clipId})`}>
          {k > 0 && <polyline points={netPts} fill="none" stroke="#787878" strokeWidth={1} strokeDasharray="6 6" />}
          {curves}
        </g>

        <line x1={px(qReq)} y1={py(pReq)} x2={px(qReq)} y2={MT + PLOT_H} stroke="#c81e1e" strokeWidth={1} />
        <line x1={ML} y1={py(pReq)} x2={px(qReq)} y2={py(pReq)} stroke="#c81e1e" strokeWidth={1} />
        <circle cx={px(qReq)} cy={py(pReq)} r={6} fill="#fff" stroke="#c81e1e" strokeWidth={3} />
      </svg>
      {legend.length > 0 && (
        <ul className="fs-legend">
          {legend.slice(0, 16).map((l, i) => (
            <li key={i}>
              <span className={"fs-swatch" + (l.dash ? " fs-swatch-dash" : "")} style={{ borderColor: l.color, background: l.dash ? "transparent" : l.color }} />
              <span>{l.label}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="fs-chart-note">
        Сплошные цветные линии — прошедшие; серый пунктир — отсеянные; красная точка — рабочая (Q, P); серый пунктир от нуля — кривая сети.
      </div>
    </div>
  );
}
