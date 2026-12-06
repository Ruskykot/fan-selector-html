/**
 * Справочники — порт repositories.py. Данные импортируются из data/*.json
 * (Vite инлайнит их в бандл, поэтому итоговый HTML автономен).
 *
 * data/ — копия справочников fan-selector-plugin/core/select-radial-fan/data/
 * исходного проекта fan-selector. При изменении исходных справочников скопируйте
 * их заново и перегенерируйте фикстуры (scripts/gen_golden_vfd.py).
 */
import fansJson from "../../data/fans.json";
import impellersJson from "../../data/impellers.json";
import motorsJson from "../../data/motors.json";
import vfdJson from "../../data/vfd.json";
import catalogJson from "../../data/catalog.json";
import configJson from "../../data/config.json";
import type { CatalogSize, Config, Fan, Impeller, Motor, Vfd } from "./types";

type FanRecord = {
  type: string;
  series: string;
  model: string;
  max_n: number;
  impeller_id: string;
  dn: number | null;
  d_over_dn: number | null;
  min_n_kw: number;
  max_n_kw: number;
  connection_type?: string;
  voltage?: string;
  active?: boolean;
};

function makeFan(item: FanRecord, impeller: Impeller): Fan {
  return {
    type: item.type,
    series: item.series,
    model: item.model,
    max_n: item.max_n,
    impeller_id: item.impeller_id,
    dn: item.dn ?? null,
    d_over_dn: item.d_over_dn ?? null,
    motor_type: "АС",
    voltage: item.voltage ?? "380/50",
    min_n_kw: item.min_n_kw ?? 0,
    max_n_kw: item.max_n_kw ?? 9999,
    mass: 0,
    connection_type: item.connection_type ?? "Фланцевое",
    active: item.active ?? true,
    impeller,
    get size() {
      return impeller.diameter;
    },
    get q_min() {
      return impeller.q_min;
    },
    get q_max() {
      return impeller.q_max;
    },
    get area_f_m2() {
      return impeller.area_f_m2;
    },
    get q_points() {
      return impeller.q_points;
    },
    get p_points() {
      return impeller.p_points;
    },
    get q_eff() {
      return impeller.q_eff;
    },
    get eff_points() {
      return impeller.eff_points;
    },
  };
}

export const IMPELLERS: Impeller[] = impellersJson as unknown as Impeller[];
const impellerById = new Map(IMPELLERS.map((i) => [i.id, i]));

/** «Пустое» колесо для вентилятора без колеса в справочнике — как impeller=None в Python. */
const NO_IMPELLER: Impeller = {
  id: "", series: "", diameter: 0, nominal: "DN", area_f_m2: 0, q_min: 0, q_max: 0,
  q_points: [], p_points: [], q_eff: [], eff_points: [],
};

export const FANS: Fan[] = (fansJson as unknown as FanRecord[]).map((item) =>
  makeFan(item, impellerById.get(item.impeller_id) ?? NO_IMPELLER),
);

export const MOTORS: Motor[] = motorsJson as unknown as Motor[];
export const VFDS: Vfd[] = vfdJson as unknown as Vfd[];
export const CATALOG: CatalogSize[] = (catalogJson as unknown as Record<string, unknown>[]).map(
  ({ type: _type, ...rest }) => rest as unknown as CatalogSize,
);
export const CFG: Config = configJson as unknown as Config;
