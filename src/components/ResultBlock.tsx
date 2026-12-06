import { fmt, workPointText } from "../format";
import type { ResultItem, SelectionResponse } from "../core/types";
import type { RegulationMode } from "../core/types";
import Chart from "./Chart";
import Table, { THROTTLE_COLUMNS, VFD_COLUMNS, type PinnedRec, type Sort } from "./Table";

/** Значения/текст для одиночных режимов (клиент плагина: cellText / sortValue). */
export function cellText(r: ResultItem, key: string): string {
  const motor = r.motor;
  const vfd = r.vfd;
  switch (key) {
    case "model": return r.model;
    case "work_point": return workPointText(r);
    case "max_n": return fmt(r.max_n, 0);
    case "d_reg_pa": return fmt(r.d_reg_pa, 1);
    case "eta_req": return r.eta_req != null ? fmt(r.eta_req * 100, 1) : "—";
    case "motor": return motor ? motor.name : "—";
    case "n_kw": return motor && motor.n_kw != null ? fmt(motor.n_kw, 1) : "—";
    case "f_hz": return fmt(r.f_hz, 2);
    case "n_rpm": return fmt(r.n_rpm, 0);
    case "vfd": return vfd ? vfd.model : "—";
    case "n_in_w": return r.n_in_w != null ? fmt(r.n_in_w / 1000, 2) : "—";
    default: return "";
  }
}

export function sortValue(r: ResultItem, key: string): number | string | null | undefined {
  const motor = r.motor;
  const vfd = r.vfd;
  switch (key) {
    case "model": return r.model || "";
    case "work_point": return r.p_work;
    case "max_n": return r.max_n;
    case "d_reg_pa": return r.d_reg_pa;
    case "eta_req": return r.eta_req;
    case "motor": return (motor && motor.name) || "";
    case "n_kw": return motor ? motor.n_kw : null;
    case "f_hz": return r.f_hz;
    case "n_rpm": return r.n_rpm;
    case "vfd": return (vfd && vfd.model) || "";
    case "n_in_w": return r.n_in_w;
    default: return null;
  }
}

interface Props {
  result: SelectionResponse | null;
  modeKey: RegulationMode;
  title: string;
  sort: Sort;
  onSort: (s: Sort) => void;
  onPin?: (rec: PinnedRec) => void;
  pinnedModel: string | null;
}

/** Блок одного режима: сводка + график + таблица (клиент плагина: ResultBlock). */
export default function ResultBlock({ result, modeKey, title, sort, onSort, onPin, pinnedModel }: Props) {
  const columns = modeKey === "VFD" ? VFD_COLUMNS : THROTTLE_COLUMNS;
  const results = result && Array.isArray(result.results) ? result.results : [];
  const passed = results.filter((r) => r && r.passed);
  const summary = result && result.summary;
  const qReq = result?.query?.q_req ?? 0;
  const pReq = result?.query?.p_req ?? 0;

  const best = passed[0];
  return (
    <div className="fs-block">
      <h3 className="fs-block-title">{title}</h3>
      {summary && (
        <div className="fs-summary">
          Прошло: <b>{summary.passed}</b> из {summary.total}
          {summary.best_model && (
            <span>
              . Лучший: <b>{summary.best_model}</b>
              {modeKey === "VFD" && best && best.f_hz != null ? <span> (f = <b>{fmt(best.f_hz, 2)}</b> Гц)</span> : null}
              {modeKey === "THROTTLE" && summary.best_d_reg_pa != null ? <span> (ΔP = <b>{fmt(summary.best_d_reg_pa, 1)}</b> Па)</span> : null}
            </span>
          )}
        </div>
      )}
      {results.length > 0 && (
        <Chart qReq={qReq} pReq={pReq} results={results} reduced={modeKey === "VFD"} title={title} />
      )}
      {result && passed.length === 0 && <div className="fs-empty">Нет подходящих вентиляторов.</div>}
      {passed.length > 0 && (
        <div>
          <Table
            columns={columns}
            rows={passed}
            sort={sort}
            onSort={onSort}
            cell={cellText}
            getter={sortValue}
            rowKey={(r) => r.model}
            vfdRaw={(r) => r.vfd}
            onRowClick={onPin ? (r) => onPin({ model: r.model, mode: modeKey, t: modeKey === "THROTTLE" ? r : null, v: modeKey === "VFD" ? r : null }) : undefined}
            pinnedModel={pinnedModel}
          />
          {onPin && <div className="fs-hint">Кликните по строке, чтобы зафиксировать вентилятор.</div>}
        </div>
      )}
    </div>
  );
}
