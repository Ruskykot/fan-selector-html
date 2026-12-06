/** Форматирование — дословный порт вспомогательных функций client.js. */
import type { CatalogSize, ResultItem } from "./core/types";

export function fmt(v: number | null | undefined, digits: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return Number(v).toFixed(digits);
}

/** Число из поля формы: значение по умолчанию — только для пустого/некорректного поля. */
export function numField(raw: unknown, fallback: number): number {
  const text = raw == null ? "" : String(raw).trim();
  if (text === "") return fallback;
  const n = Number(text);
  return Number.isFinite(n) ? n : fallback;
}

/** Фактическая рабочая точка вентилятора: «Q / P» в одну колонку через слеш. */
export function workPointText(src: { q_work?: number | null; p_work?: number | null } | null | undefined): string {
  const q = src && src.q_work;
  const p = src && src.p_work;
  const qs = q === null || q === undefined || !Number.isFinite(q) ? "—" : String(Math.round(q));
  let ps = "—";
  if (p !== null && p !== undefined && Number.isFinite(p)) {
    ps = Number(p).toFixed(1);
    if (ps.endsWith(".0")) ps = ps.slice(0, -2);
  }
  return qs + " / " + ps;
}

export function tsLabel(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return p(d.getDate()) + "." + p(d.getMonth() + 1) + "." + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

export function fmtDims(dims: Record<string, number | null> | null | undefined): string {
  if (!dims || typeof dims !== "object") return "—";
  const parts = Object.entries(dims).map(([k, v]) => k + "=" + (v == null ? "—" : v));
  return parts.length ? parts.join(", ") : "—";
}

export function fmtList(list: string[] | null | undefined): string {
  if (!Array.isArray(list) || !list.length) return "—";
  return list.join(", ");
}

export function modeLabelText(mode: string | null | undefined): string {
  return mode === "THROTTLE" ? "Дроссельное" : mode === "VFD" ? "ЧРП" : "Сравнение";
}

/** Заголовок записи истории (клиент плагина: historyTitle). */
export function historyTitle(e: {
  q: number;
  p: number;
  mode: string | null | undefined;
  pinnedModel: string | null;
  d_reg_pa: number | null;
  f_hz: number | null;
  system?: string;
  comment?: string;
}): string {
  const ml = modeLabelText(e.mode);
  let reg = "";
  if (!e.pinnedModel) {
    reg = "Нет подходящих";
  } else if (e.mode === "THROTTLE") {
    reg = "ΔP = " + fmt(e.d_reg_pa, 1) + " Па";
  } else if (e.mode === "VFD") {
    reg = "f = " + fmt(e.f_hz, 2) + " Гц";
  } else {
    if (e.d_reg_pa != null) reg = "ΔP = " + fmt(e.d_reg_pa, 1) + " Па";
    else if (e.f_hz != null) reg = "f = " + fmt(e.f_hz, 2) + " Гц";
    else reg = "Нет подходящих";
  }
  const base = e.q + " м³/ч / " + e.p + " Па · " + ml + (reg ? " · " + reg : "");
  const meta = [e.system, e.comment].filter(Boolean).join(" — ");
  return meta ? meta + " · " + base : base;
}

/** Сводные поля «закреплённого» вентилятора (как в ResultItem/CatalogSize). */
export type PinSource = Partial<ResultItem> & Partial<CatalogSize>;

export function bulkRegText(row: { regulation_mode?: string | null; best?: Pick<ResultItem, "f_hz" | "d_reg_pa"> | null }): string {
  const b = row.best;
  if (!b) return "Нет подходящих";
  if (row.regulation_mode === "VFD") return "f = " + fmt(b.f_hz, 2) + " Гц";
  return "ΔP = " + fmt(b.d_reg_pa, 1) + " Па";
}

export function bulkModeLabel(mode: string | undefined): string {
  return mode === "VFD" ? "ЧРП" : "Дроссель";
}
