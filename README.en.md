# fan-selector-html — standalone single-file fan selector

**`fan-selector.html`** is a single HTML file (≈260 KB) that opens with a double click in any
modern browser and — **with no install, Python, server or network** — selects ВР 86-77
radial fans by airflow and pressure.

[![GitHub release](https://img.shields.io/github/v/release/Ruskykot/fan-selector-html)](../../releases)
[![CI](https://img.shields.io/github/actions/workflow/status/Ruskykot/fan-selector-html/ci.yml)](../../actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

> [Русский](README.md)

## Download and open

1. Download **`fan-selector.html`** — from the [latest release](../../releases/latest) (asset) or straight from the repository root (*Raw*).
2. Open it in Chrome, Edge, Firefox or Safari. Works from `file://`, including on an air-gapped machine.

Everything is inside the file: code, styles and reference data. There are no external
requests; this is verified automatically on every build (`scripts/check-single-file.mjs`).

## Features

- **Single selection** by Q (m³/h) and P (Pa), full or static pressure:
  - *Throttle control* — ΔP, efficiency, shaft power with margin, motor;
  - *VFD control* — required frequency and speed, input power, VFD unit;
  - *Compare* VFD vs throttling on a shared chart.
- **Filters**: series, DN size, rpm.
- **P(Q) chart**: fan curves, system curve, working point, reduced curve at frequency f.
- **Pin** a fan by clicking a row — card with mass, dimensions, executions.
- **Warnings**: too few curve points (polynomial degree reduced), over-speed above 50 Hz.
- **History** (in browser `localStorage`): every selection is saved automatically, "Restore" returns the inputs, CSV runs are grouped by file.
- **Bulk selection from CSV**: downloadable template, per-row preview errors, up to 5000 rows; UTF-8 and CP1251, `;` or `,` delimiter.

## Where the math comes from

The calculation core is a **TypeScript port of the Python package `fan_selector`**
([radial-fan-selector-DSH](https://github.com/Ruskykot/radial-fan-selector-DSH), P0 version of 2026-11-11):
same formulas, statuses and sorting, line by line. The original's only numpy dependency
(`polyfit`, degree ≤ 6) is replaced by a Householder QR decomposition (`src/core/polyfit.ts`);
across all impellers the deviation from `np.polyfit` is below 1.5·10⁻⁹ Pa.

**Parity is proven by tests:** `data/golden.json` (14 points, throttle and VFD) and
`data/golden_vfd.json` (5 VFD points) are reference outputs of the Python core; the tests
in `src/core/__tests__` compare summaries, ordering and every number with the same
tolerances as the Python project.

Reference data `data/*.json` is a copy of `fan-selector-plugin/core/select-radial-fan/data/`
from the source project (54 fans, 54 impellers, 55 motors, 18 VFDs, 24 catalog cards).
When the source data changes, copy it again and regenerate the fixtures
(`scripts/gen_golden_vfd.py`, requires the Python core of the source project).

## Development

Requirements: Node ≥ 22.12, pnpm ≥ 10.

```bash
pnpm install
pnpm test      # 63 tests: core (golden, validation, CSV) + jsdom UI smoke test
pnpm build     # → fan-selector.html in the repo root + autonomy check
pnpm dev       # Vite dev server
```

See the repository layout in the [Russian README](README.md#разработка). The result contract
(`fan-result/v1`), statuses and limits match the source project; the only difference is that
`query.pressure_type` is `"FULL"|"STATIC"` here instead of the Russian enum values.

## Limitations

- History lives in the browser and does not travel with the file.
- This is an engineering selection from catalogue curves; it does not replace manufacturer documentation and qualified engineering judgement.

## License

Apache-2.0 — see [LICENSE](LICENSE). Reference-data terms are in [NOTICE](NOTICE).
