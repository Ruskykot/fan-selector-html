/**
 * Расчётное ядро — порт core.py / vfd.py / selector.py (версия P0, 11.11.2026).
 * Чистые функции без I/O; каждая повторяет Python-прототип построчно.
 */
import { polyval, polyfit, pyRound } from "./polyfit";
import type {
  Config,
  Fan,
  FanResult,
  Motor,
  PressureType,
  RegulationMode,
  ResultStatus,
  SelectionRequest,
  Vfd,
} from "./types";

// ---------------------------------------------------------------------------
// Аппроксимации (core.py: fit_curve) с кэшем по колесу — массовый подбор
// считает одно и то же колесо тысячи раз.
// ---------------------------------------------------------------------------
const curveCache = new Map<string, number[]>();

/** МНК-полином степени degree с понижением при нехватке точек (core.py:13-26). */
export function fitCurve(q: number[], p: number[], degree: number): number[] {
  const n = Math.min(q.length, p.length);
  if (n < 2) throw new Error("Недостаточно точек для аппроксимации");
  return polyfit(q.slice(0, n), p.slice(0, n), degree);
}

function cachedCurve(key: string, make: () => number[]): number[] {
  let c = curveCache.get(key);
  if (!c) {
    c = make();
    curveCache.set(key, c);
  }
  return c;
}

const polyFull = (fan: Fan, cfg: Config) =>
  cachedCurve(`${fan.impeller_id}|full|${cfg.poly_degree}`, () =>
    fitCurve(fan.q_points, fan.p_points, cfg.poly_degree),
  );
const polyStatic = (fan: Fan, cfg: Config) =>
  cachedCurve(`${fan.impeller_id}|static|${cfg.poly_degree}`, () =>
    fitCurve(fan.q_points, transformToStatic(fan.q_points, fan.p_points, fan.area_f_m2, cfg.rho_air), cfg.poly_degree),
  );
const polyEta = (fan: Fan, cfg: Config) =>
  cachedCurve(`${fan.impeller_id}|eta|${cfg.poly_degree}`, () =>
    fitCurve(fan.q_eff, fan.eff_points, Math.min(cfg.poly_degree, 3)),
  );

// ---------------------------------------------------------------------------
// Давления (core.py:29-52)
// ---------------------------------------------------------------------------
export function dynamicPressure(qM3h: number, areaFM2: number, rho: number): number {
  if (areaFM2 <= 0) throw new Error("Площадь выходного сечения должна быть > 0");
  const v = qM3h / 3600 / areaFM2;
  return (rho * v * v) / 2;
}

export function transformToStatic(
  qPoints: number[],
  pFullPoints: number[],
  areaFM2: number,
  rho: number,
): number[] {
  const result: number[] = [];
  for (let i = 0; i < Math.min(qPoints.length, pFullPoints.length); i++) {
    const v = qPoints[i] / 3600 / areaFM2;
    result.push(pFullPoints[i] - (rho * v * v) / 2);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Запас мощности, двигатель, ЧРП, предупреждения (core.py:55-61, 147-176; vfd.py:84-103)
// ---------------------------------------------------------------------------
export function safetyFactor(nShaftW: number, cfg: Config): number {
  const nKw = nShaftW / 1000;
  for (const row of cfg.safety_table) {
    if (row.max_power_kw === null || nKw < row.max_power_kw) return row.factor;
  }
  return cfg.safety_table[cfg.safety_table.length - 1].factor;
}

/** Первый минимальный подходящий двигатель (Python min → первый минимум). */
export function selectMotor(nShaftW: number, motors: Motor[], fan: Fan): Motor | null {
  const nKw = nShaftW / 1000;
  let best: Motor | null = null;
  for (const m of motors) {
    if (m.n_rpm !== fan.max_n) continue;
    if (!(fan.min_n_kw <= m.n_kw && m.n_kw <= fan.max_n_kw)) continue;
    if (!(m.n_kw >= nKw)) continue;
    if (best === null || m.n_kw < best.n_kw) best = m;
  }
  return best;
}

export function selectVfd(motor: Motor | null, vfds: Vfd[], fan: Fan): Vfd | null {
  if (motor === null) return null;
  let best: Vfd | null = null;
  for (const v of vfds) {
    if (v.u_in !== fan.voltage) continue;
    if (!(v.p_kw >= motor.n_kw)) continue;
    if (!(motor.i_nom === null || v.i_nom_a >= motor.i_nom)) continue;
    if (best === null || v.p_kw < best.p_kw) best = v;
  }
  return best;
}

/** Предупреждение о малом числе точек кривой (core.py:163-176). */
export function curveWarnings(fan: Fan, cfg: Config): string[] {
  const nPts = Math.min(fan.q_points.length, fan.p_points.length);
  if (nPts > 0 && nPts < cfg.min_points_for_degree) {
    return [
      `Кривая содержит ${nPts} точек при рекомендованном минимуме ${cfg.min_points_for_degree}: степень ` +
        `полинома понижается до ${Math.min(nPts - 1, cfg.poly_degree)}, поведение между узлами не контролируется`,
    ];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Дроссельный режим (core.py:64-144)
// ---------------------------------------------------------------------------
function newResult(fan: Fan, mode: RegulationMode): FanResult {
  return {
    fan,
    status: "OK",
    passed: false,
    d_reg_pa: 0,
    eta_req: 0,
    n_shaft_with_margin_w: 0,
    motor: null,
    warnings: [],
    q_work: 0,
    p_work: 0,
    regulation_mode: mode,
    f_hz: null,
    n_rpm: null,
    q0: null,
    n_in_w: null,
    vfd: null,
  };
}

function fail(r: FanResult, status: ResultStatus): FanResult {
  r.status = status;
  r.passed = false;
  return r;
}

export function computeOne(fan: Fan, req: SelectionRequest, motors: Motor[], cfg: Config): FanResult {
  const result = newResult(fan, "THROTTLE");

  const nPts = Math.min(fan.q_points.length, fan.p_points.length);
  if (nPts < 4) return fail(result, "НЕДОСТАТОЧНО ТОЧЕК");

  result.warnings.push(...curveWarnings(fan, cfg));

  if (!(fan.q_min <= req.q_req && req.q_req <= fan.q_max)) return fail(result, "ВНЕ ДИАПАЗОНА ПО РАСХОДУ");

  // Аппроксимация рабочей характеристики
  const full = polyFull(fan, cfg);
  let pFanAtQReq: number;
  if (req.pressure_type === "FULL") {
    pFanAtQReq = polyval(full, req.q_req);
  } else {
    pFanAtQReq = polyval(polyStatic(fan, cfg), req.q_req);
  }

  result.q_work = req.q_req;
  result.p_work = pFanAtQReq;

  if (pFanAtQReq < req.p_req) return fail(result, "КРИВАЯ НИЖЕ ТОЧКИ");

  // Дорегулирование
  result.d_reg_pa = pFanAtQReq - req.p_req;
  if (result.d_reg_pa > req.d_reg_max) return fail(result, "ПРЕВЫШЕНИЕ ДОРЕГ");

  // КПД в рабочей точке
  if (!fan.q_eff.length || !fan.eff_points.length) return fail(result, "НЕТ ДАННЫХ КПД");
  const etaAtQ = polyval(polyEta(fan, cfg), req.q_req);
  result.eta_req = Math.max(0, Math.min(1, etaAtQ));

  // Мощность на валу (всегда по полному давлению)
  let pFullPa: number;
  if (req.pressure_type === "STATIC") {
    pFullPa = req.p_req + dynamicPressure(req.q_req, fan.area_f_m2, cfg.rho_air);
  } else {
    pFullPa = pFanAtQReq;
  }
  const nShaftW = ((req.q_req / 3600) * pFullPa) / Math.max(result.eta_req, 0.01);
  result.n_shaft_with_margin_w = nShaftW * safetyFactor(nShaftW, cfg);

  result.motor = selectMotor(result.n_shaft_with_margin_w, motors, fan);
  if (result.motor === null) return fail(result, "ДВИГАТЕЛЬ НЕ ПОДОБРАН");

  result.passed = true;
  return result;
}

// ---------------------------------------------------------------------------
// Частотное регулирование (vfd.py)
// ---------------------------------------------------------------------------
/**
 * Q₀ — пересечение номинальной кривой P(Q) с параболой сети k·Q² (vfd.py:23-81).
 * Для STATIC паспортная кривая пересчитывается в статическое давление по точкам.
 */
export function networkIntersection(
  fan: Fan,
  k: number,
  cfg: Config,
  pressureType: PressureType = "FULL",
): number | null {
  const pPoints =
    pressureType === "STATIC"
      ? transformToStatic(fan.q_points, fan.p_points, fan.area_f_m2, cfg.rho_air)
      : fan.p_points.slice();
  const poly = fitCurve(fan.q_points, pPoints, cfg.poly_degree);
  const g = (q: number) => polyval(poly, q) - k * q * q;

  const qMin = fan.q_min;
  const qMax = fan.q_max;
  if (qMax <= qMin) return null;

  const n = 240;
  let bracket: [number, number] | null = null;
  let prevQ = qMin;
  let prevG = g(qMin);
  for (let i = 1; i < n; i++) {
    const q = i === n - 1 ? qMax : qMin + ((qMax - qMin) * i) / (n - 1);
    const curG = g(q);
    if (curG === 0) return q;
    if (prevG * curG < 0) {
      bracket = [prevQ, q];
      break;
    }
    prevQ = q;
    prevG = curG;
  }
  if (bracket === null) return null;

  let [a, b] = bracket;
  let ga = g(a);
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2;
    const gm = g(m);
    if (ga * gm <= 0) {
      b = m;
    } else {
      a = m;
      ga = gm;
    }
  }
  return (a + b) / 2;
}

export function computeVfdOne(
  fan: Fan,
  req: SelectionRequest,
  motors: Motor[],
  vfds: Vfd[],
  cfg: Config,
): FanResult {
  const result = newResult(fan, "VFD");

  const nPts = Math.min(fan.q_points.length, fan.p_points.length);
  if (nPts < 4) return fail(result, "НЕДОСТАТОЧНО ТОЧЕК");

  result.warnings.push(...curveWarnings(fan, cfg));

  if (!(fan.q_min <= req.q_req && req.q_req <= fan.q_max)) return fail(result, "ВНЕ ДИАПАЗОНА ПО РАСХОДУ");

  // ФР-02: коэффициент сети; ФР-03: пересечение номинальной кривой и сети
  const k = req.p_req / (req.q_req * req.q_req);
  const q0 = networkIntersection(fan, k, cfg, req.pressure_type);
  if (q0 === null || q0 <= 0) return fail(result, "NO_NETWORK_INTERSECTION");

  // ФР-04/05: относительная частота, Гц, обороты
  const f = req.q_req / q0;
  const fHz = f * cfg.vfd.f_nom_hz;
  const nRpm = f * fan.max_n;

  // ФР-06: диапазон частоты
  if (fHz < req.freq_min_hz) return fail(result, "FREQ_BELOW_MIN");
  if (fHz > req.freq_max_hz) return fail(result, "FREQ_ABOVE_MAX");
  if (fHz > cfg.vfd.f_nom_hz) {
    result.warnings.push(
      `Перекрут: ${fHz.toFixed(2)} Гц выше номинальных ${cfg.vfd.f_nom_hz.toFixed(0)} Гц — прочность рабочего ` +
        "колеса и резонансы не проверяются",
    );
  }

  // ФР-07: КПД подобием (смещение точки по расходу)
  if (!fan.q_eff.length || !fan.eff_points.length) return fail(result, "НЕТ ДАННЫХ КПД");
  const etaF = polyval(polyEta(fan, cfg), req.q_req / f);
  result.eta_req = Math.max(0, Math.min(1, etaF));

  // ФР-08: мощность на валу — всегда по полному давлению; для STATIC полное
  // давление восстанавливается как p_req + P_дин(Q_треб) — как в дроссельном режиме.
  const pFullPa =
    req.pressure_type === "STATIC"
      ? req.p_req + dynamicPressure(req.q_req, fan.area_f_m2, cfg.rho_air)
      : req.p_req;
  const nShaftW = ((req.q_req / 3600) * pFullPa) / Math.max(result.eta_req, 0.01);
  result.n_shaft_with_margin_w = nShaftW * safetyFactor(nShaftW, cfg);

  result.f_hz = pyRound(fHz, 2);
  result.n_rpm = pyRound(nRpm, 2);
  result.q0 = pyRound(q0, 2);
  result.q_work = req.q_req;
  result.p_work = req.p_req;

  // ФР-10: двигатель (по номинальной частоте)
  result.motor = selectMotor(result.n_shaft_with_margin_w, motors, fan);
  if (result.motor === null) return fail(result, "ДВИГАТЕЛЬ НЕ ПОДОБРАН");

  // ФР-09: потребляемая мощность
  result.n_in_w = pyRound(result.n_shaft_with_margin_w / (cfg.vfd.eta_vfd * cfg.vfd.eta_motor_part_load), 2);

  // ФР-11: частотный преобразователь
  result.vfd = selectVfd(result.motor, vfds, fan);
  if (result.vfd === null) return fail(result, "VFD_NOT_FOUND");

  result.passed = true;
  return result;
}

// ---------------------------------------------------------------------------
// Оркестрация (selector.py)
// ---------------------------------------------------------------------------
export function passesFilters(fan: Fan, req: SelectionRequest): boolean {
  if (!fan.active) return false;
  if (req.series.length && !req.series.includes(fan.series)) return false;
  if (req.sizes.length && !req.sizes.includes(fan.size)) return false;
  if (req.rpms.length && !req.rpms.includes(fan.max_n)) return false;
  return true;
}

/** Сначала прошедшие, затем по минимальному дорегулированию (sort стабилен, как в Python). */
export function selectFans(fans: Fan[], motors: Motor[], req: SelectionRequest, cfg: Config): FanResult[] {
  const results: FanResult[] = [];
  for (const fan of fans) {
    if (!passesFilters(fan, req)) continue;
    results.push(computeOne(fan, req, motors, cfg));
  }
  results.sort((a, b) => Number(!a.passed) - Number(!b.passed) || a.d_reg_pa - b.d_reg_pa);
  return results.slice(0, cfg.top_n);
}

/** Сначала прошедшие, затем по потребляемой мощности, частота — вторичный ключ. */
export function selectFansVfd(
  fans: Fan[],
  motors: Motor[],
  vfds: Vfd[],
  req: SelectionRequest,
  cfg: Config,
): FanResult[] {
  const results: FanResult[] = [];
  for (const fan of fans) {
    if (!passesFilters(fan, req)) continue;
    results.push(computeVfdOne(fan, req, motors, vfds, cfg));
  }
  const nIn = (r: FanResult) => (r.n_in_w === null ? Infinity : r.n_in_w);
  const fHz = (r: FanResult) => (r.f_hz === null ? Infinity : r.f_hz);
  results.sort(
    (a, b) => Number(!a.passed) - Number(!b.passed) || nIn(a) - nIn(b) || fHz(a) - fHz(b),
  );
  return results.slice(0, cfg.top_n);
}
