/**
 * Доменные модели — порт fan_selector/models.py (версия P0, 11.11.2026).
 * Строки давления/режима — "FULL"|"STATIC" и "THROTTLE"|"VFD"
 * (в Python enum давления хранит русские значения; здесь контракт единый для UI и истории).
 */

export type PressureType = "FULL" | "STATIC";
export type RegulationMode = "THROTTLE" | "VFD";
/** Режим, выбираемый в UI: два расчётных + сравнение. */
export type SelectionKind = RegulationMode | "COMPARE";

/** Статусы — точные строки ResultStatus (models.py). */
export type ResultStatus =
  | "OK"
  | "ВНЕ ДИАПАЗОНА ПО РАСХОДУ"
  | "НЕДОСТАТОЧНО ТОЧЕК"
  | "КРИВАЯ НИЖЕ ТОЧКИ"
  | "ПРЕВЫШЕНИЕ ДОРЕГ"
  | "НЕТ ДАННЫХ КПД"
  | "ДВИГАТЕЛЬ НЕ ПОДОБРАН"
  | "FREQ_BELOW_MIN"
  | "FREQ_ABOVE_MAX"
  | "NO_NETWORK_INTERSECTION"
  | "VFD_NOT_FOUND";

export interface Impeller {
  id: string;
  series: string;
  diameter: number;
  nominal: string;
  area_f_m2: number;
  q_min: number;
  q_max: number;
  q_points: number[];
  p_points: number[];
  q_eff: number[];
  eff_points: number[];
}

/** Карточка вентилятора (fans.json) с присоединённым рабочим колесом. */
export interface Fan {
  readonly type: string;
  readonly series: string;
  readonly model: string;
  readonly max_n: number;
  readonly impeller_id: string;
  readonly dn: number | null;
  readonly d_over_dn: number | null;
  readonly motor_type: string;
  readonly voltage: string;
  readonly min_n_kw: number;
  readonly max_n_kw: number;
  readonly mass: number;
  readonly connection_type: string;
  readonly active: boolean;
  readonly impeller: Impeller;
  // Прокси к колесу — как properties в models.Fan
  readonly size: number;
  readonly q_min: number;
  readonly q_max: number;
  readonly area_f_m2: number;
  readonly q_points: number[];
  readonly p_points: number[];
  readonly q_eff: number[];
  readonly eff_points: number[];
}

export interface Motor {
  name: string;
  n_kw: number;
  n_rpm: number;
  i_nom: number | null;
}

export interface Vfd {
  model: string;
  p_kw: number;
  i_nom_a: number;
  u_in: string;
  phase: string;
}

export interface CatalogSize {
  series: string;
  dn: number;
  d_over_dn: number;
  model: string;
  max_n: number | null;
  min_n_kw: number | null;
  max_n_kw: number | null;
  dims: Record<string, number | null>;
  mass: number | null;
  motors: string[];
  executions: string[];
  impeller_id: string;
}

export interface SafetyRow {
  max_power_kw: number | null;
  factor: number;
}

export interface Config {
  rho_air: number;
  poly_degree: number;
  min_points_for_degree: number;
  default_d_reg_max_pa: number;
  default_q_display: number;
  top_n: number;
  validation: { q_min: number; q_max: number; p_min: number; p_max: number };
  safety_table: SafetyRow[];
  vfd: {
    f_nom_hz: number;
    f_min_hz_default: number;
    f_max_hz_default: number;
    eta_vfd: number;
    eta_motor_part_load: number;
  };
}

export interface Filters {
  series: string[];
  sizes: number[];
  rpms: number[];
}

export interface SelectionRequest {
  q_req: number;
  p_req: number;
  pressure_type: PressureType;
  d_reg_max: number;
  t_air: number;
  series: readonly unknown[];
  sizes: readonly number[];
  rpms: readonly number[];
  regulation_mode: RegulationMode;
  freq_min_hz: number;
  freq_max_hz: number;
}

export interface FanResult {
  fan: Fan;
  status: ResultStatus;
  passed: boolean;
  d_reg_pa: number;
  eta_req: number;
  n_shaft_with_margin_w: number;
  motor: Motor | null;
  /** Предупреждения: мало точек кривой, перекрут > 50 Гц. */
  warnings: string[];
  q_work: number;
  p_work: number;
  regulation_mode: RegulationMode;
  f_hz: number | null;
  n_rpm: number | null;
  q0: number | null;
  n_in_w: number | null;
  vfd: Vfd | null;
}

export interface MotorInfo {
  name: string;
  n_kw: number;
  n_rpm: number;
  i_nom: number | null;
}

export interface VfdInfo {
  model: string;
  p_kw: number;
  i_nom_a: number;
  u_in: string;
  phase: string;
}

export interface CurvePoints {
  q_points: number[];
  p_points: number[];
  q_eff: number[];
  eff_points: number[];
  q_min: number;
  q_max: number;
}

/** Одна строка результата — форма _result_to_dict из select.py. */
export interface ResultItem {
  model: string;
  series: string;
  size: number;
  dn: number | null;
  d_over_dn: number | null;
  max_n: number;
  dims: Record<string, number | null>;
  mass: number | null;
  executions: string[];
  status: ResultStatus;
  passed: boolean;
  d_reg_pa: number;
  eta_req: number;
  n_shaft_with_margin_w: number;
  n_shaft_kw: number;
  motor: MotorInfo | null;
  /** Устаревшее поле: шум не рассчитывается, всегда null (контракт fan-result/v1). */
  noise_body_dba: null;
  warnings: string[];
  q_work: number;
  p_work: number;
  regulation_mode: RegulationMode;
  f_hz: number | null;
  n_rpm: number | null;
  q0: number | null;
  n_in_w: number | null;
  vfd: VfdInfo | null;
  curve: CurvePoints;
}

export interface SelectionQuery {
  q_req: number;
  p_req: number;
  pressure_type: PressureType;
  d_reg_max: number;
  t_air: number;
  series: unknown[];
  sizes: number[];
  rpms: number[];
  regulation_mode: RegulationMode;
  freq_min_hz: number;
  freq_max_hz: number;
}

export interface SelectionError {
  code: string;
  message: string;
}

export interface SelectionSummary {
  total: number;
  passed: number;
  best_model: string | null;
  best_d_reg_pa: number | null;
}

export interface SelectionResponse {
  schema: string;
  query?: SelectionQuery;
  summary?: SelectionSummary;
  results?: ResultItem[];
  error?: SelectionError;
}

export interface ComparePart {
  summary: SelectionSummary;
  results: ResultItem[];
}

export interface CompareResponse {
  schema: string;
  query?: SelectionQuery;
  throttle?: ComparePart;
  vfd?: ComparePart;
  error?: SelectionError;
}

export interface CatalogItem extends Omit<CatalogSize, "max_n" | "min_n_kw" | "max_n_kw"> {
  max_n: number | null;
  min_n_kw: number | null;
  max_n_kw: number | null;
}
