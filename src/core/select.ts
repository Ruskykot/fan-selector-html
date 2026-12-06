/**
 * Универсальный адаптер подбора — порт select.py (версия P0, 11.11.2026).
 * runSelection никогда не бросает: ошибки возвращаются как {error}.
 * Отклонение от Python: query.pressure_type — "FULL"|"STATIC" (в Python —
 * русское значение enum); на расчёт и UI это не влияет.
 */
import { CATALOG, CFG, FANS, MOTORS, VFDS } from "./data";
import { selectFans, selectFansVfd } from "./engine";
import { pyRound } from "./polyfit";
import type {
  CatalogItem,
  CatalogSize,
  ComparePart,
  CompareResponse,
  Fan,
  FanResult,
  Motor,
  PressureType,
  RegulationMode,
  ResultItem,
  SelectionRequest,
  SelectionError,
  SelectionResponse,
  Vfd,
} from "./types";

export const RESULT_SCHEMA = "fan-result/v1";

const PRESSURE_ALIASES: Record<string, PressureType> = { full: "FULL", static: "STATIC" };
/** Русские значения enum PressureType — принимаются как в Python (`PressureType(text)`). */
const PRESSURE_VALUES: Record<string, PressureType> = { Полное: "FULL", Статическое: "STATIC" };
const REGULATION_ALIASES: Record<string, RegulationMode> = {
  throttle: "THROTTLE",
  vfd: "VFD",
  frequency: "VFD",
  "частотное": "VFD",
  "чрп": "VFD",
  "дроссельное": "THROTTLE",
};
const REGULATION_VALUES: Record<string, RegulationMode> = { THROTTLE: "THROTTLE", VFD: "VFD" };

/** Как Python repr() для сообщений об ошибках. */
function repr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return Number.isInteger(v) ? `${v}.0` : String(v);
  if (typeof v === "string") return v.includes("'") && !v.includes('"') ? `"${v}"` : `'${v}'`;
  return String(v);
}

/** Привести значение к конечному числу (select.py: _as_float). */
function asFloat(value: unknown, field: string, def: number | null = null): number {
  if (value === null || value === undefined) {
    if (def !== null) return def;
    throw new Error(`Поле '${field}' обязательно`);
  }
  if (typeof value === "boolean") {
    throw new Error(`Поле '${field}' должно быть числом, получено ${repr(value)}`);
  }
  const text = typeof value === "number" ? "" : String(value).trim();
  const num = typeof value === "number" ? value : Number(text);
  // float('nan')/float('inf') в Python проходят, но отклоняются как неконечные
  const nonFiniteLiteral = typeof value === "number" || /^[+-]?(nan|inf(inity)?)$/i.test(text);
  if (Number.isNaN(num) && !nonFiniteLiteral) {
    throw new Error(`Поле '${field}' должно быть числом, получено ${repr(value)}`);
  }
  if (!Number.isFinite(num)) {
    throw new Error(`Поле '${field}' должно быть конечным числом, получено ${repr(value)}`);
  }
  return num;
}

function checkRange(value: number, field: string, lo: number, hi: number): void {
  if (value < lo || value > hi) {
    throw new Error(`Поле '${field}' = ${repr(value)} вне допустимого диапазона [${repr(lo)}; ${repr(hi)}]`);
  }
}

function asTuple(value: unknown): unknown[] {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) return [];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return [value];
  if (Array.isArray(value)) return value.slice();
  return [];
}

function asNumberTuple(value: unknown, field: string): number[] {
  return asTuple(value).map((item) => asFloat(item, field));
}

function parsePressureType(value: unknown): PressureType {
  if (value === null || value === undefined) return "FULL";
  const text = String(value).trim();
  const direct = PRESSURE_VALUES[text];
  if (direct) return direct;
  const alias = PRESSURE_ALIASES[text.toLowerCase()];
  if (alias) return alias;
  const allowed = [...new Set([...Object.keys(PRESSURE_VALUES), ...Object.keys(PRESSURE_ALIASES)])].sort();
  throw new Error(`Поле 'pressure_type' должно быть одним из: ${allowed.join(", ")}; получено ${repr(value)}`);
}

function parseRegulationMode(value: unknown): RegulationMode {
  if (value === null || value === undefined) return "THROTTLE";
  const text = String(value).trim();
  const direct = REGULATION_VALUES[text];
  if (direct) return direct;
  const alias = REGULATION_ALIASES[text.toLowerCase()];
  if (alias) return alias;
  const allowed = [...new Set([...Object.keys(REGULATION_VALUES), ...Object.keys(REGULATION_ALIASES)])].sort();
  throw new Error(`Поле 'regulation_mode' должно быть одним из: ${allowed.join(", ")}; получено ${repr(value)}`);
}

export function parseRequest(payload: unknown): SelectionRequest {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Входные данные должны быть JSON-объектом");
  }
  const p = payload as Record<string, unknown>;
  const v = CFG.validation;

  const qReq = asFloat(p.q_req, "q_req");
  const pReq = asFloat(p.p_req, "p_req");
  checkRange(qReq, "q_req", v.q_min, v.q_max);
  checkRange(pReq, "p_req", v.p_min, v.p_max);

  const pressureType = parsePressureType(p.pressure_type ?? "FULL");

  const dRegMax = asFloat(p.d_reg_max, "d_reg_max", CFG.default_d_reg_max_pa);
  if (dRegMax < 0) throw new Error(`Поле 'd_reg_max' должно быть >= 0, получено ${repr(dRegMax)}`);
  const tAir = asFloat(p.t_air, "t_air", 20);

  const regulationMode = parseRegulationMode(p.regulation_mode ?? "THROTTLE");

  const freqMinHz = asFloat(p.freq_min_hz, "freq_min_hz", CFG.vfd.f_min_hz_default);
  const freqMaxHz = asFloat(p.freq_max_hz, "freq_max_hz", CFG.vfd.f_max_hz_default);
  if (freqMaxHz <= freqMinHz) {
    throw new Error(
      `Поле 'freq_max_hz' (${repr(freqMaxHz)}) должно быть больше 'freq_min_hz' (${repr(freqMinHz)})`,
    );
  }

  return {
    q_req: qReq,
    p_req: pReq,
    pressure_type: pressureType,
    d_reg_max: dRegMax,
    t_air: tAir,
    series: asTuple(p.series),
    sizes: asNumberTuple(p.sizes, "sizes"),
    rpms: asNumberTuple(p.rpms, "rpms"),
    regulation_mode: regulationMode,
    freq_min_hz: freqMinHz,
    freq_max_hz: freqMaxHz,
  };
}

function motorToDict(m: Motor | null) {
  return m ? { name: m.name, n_kw: m.n_kw, n_rpm: m.n_rpm, i_nom: m.i_nom } : null;
}

function vfdToDict(v: Vfd | null) {
  return v ? { model: v.model, p_kw: v.p_kw, i_nom_a: v.i_nom_a, u_in: v.u_in, phase: v.phase } : null;
}

/** Каталожная карточка по (series, dn, d_over_dn) — select.py:260-272. */
function catalogByFan(catalog: CatalogSize[], fan: Fan): CatalogSize | null {
  for (const c of catalog) {
    if (c.series !== fan.series) continue;
    if (fan.dn !== null && Math.abs(c.dn - fan.dn) > 1e-6) continue;
    if (fan.d_over_dn !== null && Math.abs(c.d_over_dn - fan.d_over_dn) > 1e-6) continue;
    return c;
  }
  return null;
}

export function resultToDict(r: FanResult): ResultItem {
  const fan = r.fan;
  const cat = catalogByFan(CATALOG, fan);
  const roundOr = (v: number | null, d: number) => (v === null ? null : pyRound(v, d));
  return {
    model: fan.model,
    series: fan.series,
    size: fan.size,
    dn: fan.dn,
    d_over_dn: fan.d_over_dn,
    max_n: fan.max_n,
    dims: cat ? cat.dims : {},
    mass: cat ? cat.mass : null,
    executions: cat ? cat.executions : [],
    status: r.status,
    passed: r.passed,
    d_reg_pa: pyRound(r.d_reg_pa, 2),
    eta_req: pyRound(r.eta_req, 4),
    n_shaft_with_margin_w: pyRound(r.n_shaft_with_margin_w, 2),
    n_shaft_kw: pyRound(r.n_shaft_with_margin_w / 1000, 4),
    motor: motorToDict(r.motor),
    noise_body_dba: null,
    warnings: r.warnings.slice(),
    q_work: pyRound(r.q_work, 2),
    p_work: pyRound(r.p_work, 2),
    regulation_mode: r.regulation_mode,
    f_hz: roundOr(r.f_hz, 2),
    n_rpm: roundOr(r.n_rpm, 2),
    q0: roundOr(r.q0, 2),
    n_in_w: roundOr(r.n_in_w, 2),
    vfd: vfdToDict(r.vfd),
    curve: {
      q_points: fan.q_points.slice(),
      p_points: fan.p_points.slice(),
      q_eff: fan.q_eff.slice(),
      eff_points: fan.eff_points.slice(),
      q_min: fan.q_min,
      q_max: fan.q_max,
    },
  };
}

function calculate(req: SelectionRequest): FanResult[] {
  if (req.regulation_mode === "VFD") return selectFansVfd(FANS, MOTORS, VFDS, req, CFG);
  return selectFans(FANS, MOTORS, req, CFG);
}

function invalidInput(e: unknown): SelectionResponse {
  return { schema: RESULT_SCHEMA, error: { code: "INVALID_INPUT", message: String((e as Error).message) } };
}

export function runSelection(payload: unknown): SelectionResponse {
  let req: SelectionRequest;
  try {
    req = parseRequest(payload);
  } catch (e) {
    return invalidInput(e);
  }
  const results = calculate(req).map(resultToDict);
  const passed = results.filter((r) => r.passed);
  return {
    schema: RESULT_SCHEMA,
    query: {
      q_req: req.q_req,
      p_req: req.p_req,
      pressure_type: req.pressure_type,
      d_reg_max: req.d_reg_max,
      t_air: req.t_air,
      series: req.series.slice(),
      sizes: req.sizes.slice(),
      rpms: req.rpms.slice(),
      regulation_mode: req.regulation_mode,
      freq_min_hz: req.freq_min_hz,
      freq_max_hz: req.freq_max_hz,
    },
    summary: {
      total: results.length,
      passed: passed.length,
      best_model: passed.length ? passed[0].model : null,
      best_d_reg_pa: passed.length ? passed[0].d_reg_pa : null,
    },
    results,
  };
}

/** Сравнение дроссельного и частотного регулирования (select.py:403-438, без PNG). */
export function runComparison(payload: unknown): CompareResponse {
  const base = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  const throttle = runSelection({ ...base, regulation_mode: "THROTTLE" });
  if (throttle.error) return { schema: "fan-compare/v1", error: throttle.error };
  const vfd = runSelection({ ...base, regulation_mode: "VFD" });
  if (vfd.error) return { schema: "fan-compare/v1", error: vfd.error };
  const part = (r: SelectionResponse): ComparePart | SelectionError => {
    if (!r.summary || !r.results) return { code: "CALC_ERROR", message: "Пустой результат подбора" };
    return { summary: r.summary, results: r.results };
  };
  const t = part(throttle);
  const v = part(vfd);
  if ("code" in t) return { schema: "fan-compare/v1", error: t };
  if ("code" in v) return { schema: "fan-compare/v1", error: v };
  return { schema: "fan-compare/v1", query: throttle.query, throttle: t, vfd: v };
}

/** Каталожная информация по типоразмерам (select.py:275-315). */
export function catalogLookup(payload: Record<string, unknown> = {}): { schema: string; count: number; items: CatalogItem[] } {
  const seriesF = new Set(Array.isArray(payload.series) ? (payload.series as string[]) : []);
  const dnF = payload.dn === undefined || payload.dn === null ? null : Number(payload.dn);
  const ddnF = payload.d_over_dn === undefined || payload.d_over_dn === null ? null : Number(payload.d_over_dn);
  const items: CatalogItem[] = [];
  for (const c of CATALOG) {
    if (seriesF.size && !seriesF.has(c.series)) continue;
    if (dnF !== null && Math.abs(c.dn - dnF) > 1e-6) continue;
    if (ddnF !== null && Math.abs(c.d_over_dn - ddnF) > 1e-6) continue;
    items.push({
      series: c.series, dn: c.dn, d_over_dn: c.d_over_dn, model: c.model,
      max_n: c.max_n, min_n_kw: c.min_n_kw, max_n_kw: c.max_n_kw,
      dims: c.dims, mass: c.mass, executions: c.executions, motors: c.motors, impeller_id: c.impeller_id,
    });
  }
  return { schema: "fan-catalog/v1", count: items.length, items };
}
