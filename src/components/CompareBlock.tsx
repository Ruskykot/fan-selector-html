import { fmt, workPointText } from "../format";
import type { CompareResponse, ResultItem } from "../core/types";
import Chart from "./Chart";
import { Table, COMPARE_COLUMNS, type CompareRow, type PinnedRec, type Sort } from "./Table";

function compareCellText(r: CompareRow, key: string): string {
  const t = r.t;
  const v = r.v;
  switch (key) {
    case "model": return r.model;
    case "work_point": return workPointText(r.t || r.v);
    case "mode": return r.mode === "THROTTLE" ? "Дроссель" : "ЧРП";
    case "d_reg_pa": return t ? fmt(t.d_reg_pa, 1) : "—";
    case "f_hz": return v ? fmt(v.f_hz, 2) : "—";
    case "motor": {
      const src = t || v;
      const motor = src ? src.motor : null;
      if (!motor) return "—";
      return motor.n_kw != null ? `${motor.name} · ${fmt(motor.n_kw, 1)} кВт` : motor.name;
    }
    case "vfd": return v ? (v.vfd ? v.vfd.model : "—") : "—";
    default: return "";
  }
}

function compareSortValue(r: CompareRow, key: string): number | string | null | undefined {
  const t = r.t;
  const v = r.v;
  switch (key) {
    case "model": return r.model || "";
    case "work_point": return (t || v)?.p_work;
    case "mode": return r.mode === "THROTTLE" ? 0 : 1;
    case "d_reg_pa": return t ? t.d_reg_pa : null;
    case "f_hz": return v ? v.f_hz : null;
    case "motor": return ((t || v)?.motor?.name) || "";
    case "vfd": return v ? v.vfd?.model || "" : "";
    default: return null;
  }
}

interface Props {
  compare: CompareResponse | null;
  sort: Sort;
  onSort: (s: Sort) => void;
  onPin?: (rec: PinnedRec) => void;
  pinnedModel: string | null;
  pinned: PinnedRec | null;
}

/** Блок сравнения (клиент плагина: CompareBlock): сводка + общий график + таблица. */
export default function CompareBlock({ compare, sort, onSort, onPin, pinnedModel, pinned }: Props) {
  const t = compare && compare.throttle;
  const v = compare && compare.vfd;
  const tResults: ResultItem[] = t ? t.results : [];
  const vResults: ResultItem[] = v ? v.results : [];

  // одна строка — один вариант вентилятора (отдельно дроссель и ЧРП)
  const tMap = new Map(tResults.map((r) => [r.model, r]));
  const vMap = new Map(vResults.map((r) => [r.model, r]));
  const models: string[] = [];
  const seen = new Set<string>();
  for (const r of tResults) if (r.passed && !seen.has(r.model)) { seen.add(r.model); models.push(r.model); }
  for (const r of vResults) if (r.passed && !seen.has(r.model)) { seen.add(r.model); models.push(r.model); }
  const rows: CompareRow[] = [];
  models.forEach((m) => {
    const tr = tMap.get(m);
    const vr = vMap.get(m);
    if (tr && tr.passed) rows.push({ key: m + "|T", model: m, mode: "THROTTLE", t: tr, v: null });
    if (vr && vr.passed) rows.push({ key: m + "|V", model: m, mode: "VFD", t: null, v: vr });
  });
  const pinnedKey = pinned ? (pinned.t ? pinned.model + "|T" : pinned.v ? pinned.model + "|V" : null) : null;

  const qReq = compare?.query?.q_req ?? 0;
  const pReq = compare?.query?.p_req ?? 0;

  return (
    <div className="fs-block">
      <h3 className="fs-block-title">Сравнение ЧРП и дорегулирования</h3>
      {t && v && (
        <div className="fs-summary">
          Дроссельное: <b>{t.summary.passed}</b> из {t.summary.total}
          {t.summary.best_model ? <span> (лучший <b>{t.summary.best_model}</b>)</span> : null}
          {" · "}ЧРП: <b>{v.summary.passed}</b> из {v.summary.total}
          {v.summary.best_model ? <span> (лучший <b>{v.summary.best_model}</b>)</span> : null}
        </div>
      )}
      {compare && (tResults.length > 0 || vResults.length > 0) && (
        <Chart qReq={qReq} pReq={pReq} results={tResults} vfdResults={vResults} compare title="Сравнение" />
      )}
      {rows.length === 0 && <div className="fs-empty">Нет подходящих вентиляторов.</div>}
      {rows.length > 0 && (
        <div>
          <Table
            columns={COMPARE_COLUMNS}
            rows={rows}
            sort={sort}
            onSort={onSort}
            cell={compareCellText}
            getter={compareSortValue}
            rowKey={(r) => r.key}
            vfdRaw={(r) => (r.v ? r.v.vfd : null)}
            onRowClick={onPin ? (r) => onPin({ model: r.model, mode: "COMPARE", t: r.mode === "THROTTLE" ? r.t : null, v: r.mode === "VFD" ? r.v : null }) : undefined}
            pinnedModel={pinnedModel}
            pinnedKey={pinnedKey}
            pinnedModelOf={(r) => r.model}
          />
          {onPin && <div className="fs-hint">Кликните по строке, чтобы зафиксировать вентилятор.</div>}
        </div>
      )}
    </div>
  );
}
