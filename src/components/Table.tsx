import type { ReactNode } from "react";
import type { ResultItem } from "../core/types";
import type { SelectionKind } from "../core/types";

/** Универсальная таблица с сортировкой, пин-выделением и кликом по строке (клиент плагина: Table). */
export interface Column {
  key: string;
  label: string;
  numeric: boolean;
}

export interface Sort {
  key: string | null;
  dir: "asc" | "desc";
}

type CellValue = number | string | null | undefined;

export function compareGeneric<R>(
  a: R,
  b: R,
  key: string,
  dir: "asc" | "desc",
  getter: (r: R, key: string) => CellValue,
): number {
  const va = getter(a, key);
  const vb = getter(b, key);
  const na = va === null || va === undefined || va === "";
  const nb = vb === null || vb === undefined || vb === "";
  if (na && nb) return 0;
  if (na) return 1;
  if (nb) return -1;
  const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "ru");
  return dir === "asc" ? cmp : -cmp;
}

interface TableProps<R> {
  columns: Column[];
  rows: R[];
  sort: Sort;
  onSort: (s: Sort) => void;
  cell: (r: R, key: string) => ReactNode;
  getter: (r: R, key: string) => CellValue;
  rowKey: (r: R) => string;
  onRowClick?: (r: R) => void;
  pinnedModel?: string | null;
  pinnedKey?: string | null;
  pinnedModelOf?: (r: R) => string;
  vfdRaw?: (r: R) => unknown;
}

export function Table<R>(props: TableProps<R>) {
  const { columns, rows, sort, onSort, cell, getter, rowKey, onRowClick, pinnedModel, pinnedKey } = props;
  const sortKey = sort ? sort.key : null;
  const sorted = sortKey ? rows.slice().sort((a, b) => compareGeneric(a, b, sortKey, sort.dir, getter)) : rows;
  return (
    <table className="fs-table">
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              className={(c.numeric ? "fs-num " : "") + "fs-th"}
              onClick={() => onSort({ key: c.key, dir: sortKey === c.key && sort.dir === "asc" ? "desc" : "asc" })}
            >
              {c.label}
              {sortKey === c.key ? <span className="fs-sort-ind">{sort.dir === "asc" ? "↑" : "↓"}</span> : null}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => {
          const rawVfd = props.vfdRaw ? props.vfdRaw(r) : null;
          const model = props.pinnedModelOf ? props.pinnedModelOf(r) : (r as { model?: string }).model;
          const isPinned = pinnedKey ? rowKey(r) === pinnedKey : !!(pinnedModel && model === pinnedModel);
          return (
            <tr
              key={rowKey(r)}
              className={(onRowClick ? "fs-click " : "") + (isPinned ? "fs-tr-pinned" : "")}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              title={onRowClick ? "Зафиксировать вентилятор" : undefined}
            >
              {columns.map((c) => {
                let cls = c.numeric ? "fs-num" : "";
                if (c.key === "vfd") cls = rawVfd ? "fs-pair" : "fs-miss";
                return (
                  <td key={c.key} className={cls}>
                    {cell(r, c.key)}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export const THROTTLE_COLUMNS: Column[] = [
  { key: "model", label: "Модель", numeric: false },
  { key: "work_point", label: "Рабочая точка (Q/P)", numeric: true },
  { key: "max_n", label: "n, об/мин", numeric: true },
  { key: "d_reg_pa", label: "ΔP, Па", numeric: true },
  { key: "eta_req", label: "КПД, %", numeric: true },
  { key: "motor", label: "Двигатель", numeric: false },
  { key: "n_kw", label: "N, кВт", numeric: true },
];

export const VFD_COLUMNS: Column[] = [
  { key: "model", label: "Модель", numeric: false },
  { key: "work_point", label: "Рабочая точка (Q/P)", numeric: true },
  { key: "f_hz", label: "f, Гц", numeric: true },
  { key: "n_rpm", label: "n, об/мин", numeric: true },
  { key: "eta_req", label: "КПД, %", numeric: true },
  { key: "motor", label: "Двигатель", numeric: false },
  { key: "vfd", label: "ЧРП", numeric: false },
  { key: "n_in_w", label: "N вх, кВт", numeric: true },
];

/** Строка таблицы сравнения: один вариант вентилятора (отдельно дроссель и ЧРП). */
export interface CompareRow {
  key: string;
  model: string;
  mode: Exclude<SelectionKind, "COMPARE">;
  t: ResultItem | null;
  v: ResultItem | null;
}

export const COMPARE_COLUMNS: Column[] = [
  { key: "model", label: "Вентилятор", numeric: false },
  { key: "mode", label: "Режим", numeric: false },
  { key: "work_point", label: "Рабочая точка (Q/P)", numeric: true },
  { key: "d_reg_pa", label: "ΔP, Па", numeric: true },
  { key: "f_hz", label: "f, Гц", numeric: true },
  { key: "motor", label: "Двигатель", numeric: false },
  { key: "vfd", label: "ЧРП", numeric: false },
];

/** «Закреплённый» вентилятор (pin). */
export interface PinnedRec {
  model: string;
  mode: SelectionKind;
  t: ResultItem | null;
  v: ResultItem | null;
}

export default Table;
