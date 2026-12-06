/**
 * Массовый подбор по CSV — порт CSV-части run_once.py (parse_csv / batch).
 * Файл читается в браузере: ArrayBuffer -> текст (UTF-8, fallback CP1251).
 */
import { CFG } from "./data";
import { runSelection } from "./select";
import type { MotorInfo, PressureType, RegulationMode, ResultItem, VfdInfo } from "./types";

export const MAX_BATCH_ROWS = 5000;
/** Лимит размера файла — как MAX_BODY_BYTES на сервере плагина. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Эталонный шаблон (index.js: CSV_TEMPLATE) — с BOM, чтобы Excel открывал кириллицу. */
export const CSV_TEMPLATE =
  "\uFEFF" +
  [
    "Система;Комментарий;Расход Q, м³/ч;Давление P, Па;Тип давления;Режим;Дорегулирование ΔP, Па;Температура, °C;f мин, Гц;f макс, Гц",
    "П1;приток;7500;700;Полное;Дроссельное;1500;20;20;60",
    "П2;вытяжка;12000;850;Полное;ЧРП;1500;20;30;50",
  ].join("\r\n") +
  "\r\n";

export function downloadTemplate(): void {
  const blob = new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "шаблон_подбора.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Декодирование и разбор таблицы
// ---------------------------------------------------------------------------
export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder("windows-1251").decode(buffer);
    } catch {
      return new TextDecoder("utf-8").decode(buffer);
    }
  }
}

/**
 * Разбор CSV (RFC 4180): кавычки с ""-экранированием, переносы внутри кавычек,
 * разделитель ';' если он есть в первой строке, иначе ','. BOM отбрасывается.
 */
export function parseCsv(text: string): string[][] {
  if (text.length > 0 && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r\n|\n|\r/)[0] ?? "";
  const delim = firstLine.includes(";") ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Заголовок -> ключ поля (run_once.py: _map_header). */
export function mapHeader(raw: string | undefined | null): string | null {
  const h = String(raw ?? "").replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!h) return null;
  const exact: Record<string, string> = {
    q: "q_req", q_req: "q_req", qreq: "q_req",
    p: "p_req", p_req: "p_req", preq: "p_req",
    pressure_type: "pressure_type", pressuretype: "pressure_type",
    regulation_mode: "regulation_mode", regulationmode: "regulation_mode",
    mode: "regulation_mode",
    d_reg_max: "d_reg_max", dregmax: "d_reg_max",
    t_air: "t_air", tair: "t_air",
    freq_min_hz: "freq_min_hz", freq_max_hz: "freq_max_hz",
    fmin: "freq_min_hz", fmax: "freq_max_hz",
    system: "system", comment: "comment",
  };
  if (h in exact) return exact[h];
  if (h.includes("систем")) return "system";
  if (h.includes("коммент") || h.includes("примечани")) return "comment";
  if (h.includes("расход") || h.includes("производительност")) return "q_req";
  if (h.includes("тип давлен")) return "pressure_type";
  if (h.includes("дорегул")) return "d_reg_max";
  if (h.includes("температур")) return "t_air";
  if (h.includes("мин") && (h.includes("частот") || h.includes("гц") || h.startsWith("f"))) return "freq_min_hz";
  if (h.includes("макс") && (h.includes("частот") || h.includes("гц") || h.startsWith("f"))) return "freq_max_hz";
  if (h.includes("режим") || h.includes("регулирован")) return "regulation_mode";
  if (h.includes("давлен")) return "p_req";
  return null;
}

export function normNum(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  const s = v.trim();
  if (s === "") return null;
  const num = Number(s.replace(/,/g, ".").replace(/[ \u00A0]/g, ""));
  return Number.isFinite(num) ? num : null;
}

export function parsePressure(v: string | undefined): PressureType {
  const s = (v ?? "").trim().toLowerCase();
  if (["static", "статическое", "статич", "статический"].includes(s)) return "STATIC";
  return "FULL";
}

export function parseMode(v: string | undefined): RegulationMode | "COMPARE" {
  const s = (v ?? "").trim().toLowerCase();
  if (["vfd", "чрп", "частотное", "частотный", "frequency", "частотное регулирование"].includes(s)) return "VFD";
  if (["compare", "сравнение", "сравнения", "сравн"].includes(s)) return "COMPARE";
  return "THROTTLE";
}

export interface BatchPoint {
  q_req: number;
  p_req: number;
  pressure_type: PressureType;
  regulation_mode: RegulationMode;
  system: string;
  comment: string;
  d_reg_max?: number;
  t_air?: number;
  freq_min_hz?: number;
  freq_max_hz?: number;
}

/** Строка таблицы -> точка подбора; бросает Error с текстом как в Python. */
export function rowToPoint(mapping: (string | null)[], row: string[]): BatchPoint {
  const raw: Record<string, string> = {};
  const n = Math.min(mapping.length, row.length);
  for (let i = 0; i < n; i++) {
    const key = mapping[i];
    if (key) raw[key] = (row[i] ?? "").trim();
  }
  const q = normNum(raw.q_req);
  const p = normNum(raw.p_req);
  if (q === null || q <= 0 || p === null || p <= 0) throw new Error("задайте положительные Q и P");
  const point: BatchPoint = {
    q_req: q,
    p_req: p,
    pressure_type: parsePressure(raw.pressure_type),
    regulation_mode: parseMode(raw.regulation_mode) as RegulationMode,
    system: raw.system ?? "",
    comment: raw.comment ?? "",
  };
  for (const key of ["d_reg_max", "t_air", "freq_min_hz", "freq_max_hz"] as const) {
    const val = normNum(raw[key]);
    if (val !== null) point[key] = val;
  }
  if (parseMode(raw.regulation_mode) === "COMPARE") {
    throw new Error("Сравнение доступно только в единичном подборе");
  }
  return point;
}

export interface ParsedTable {
  header: string[];
  mapping: (string | null)[];
  dataRows: string[][];
}

export function parseTable(text: string): ParsedTable {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error("Файл пуст");
  const header = rows[0];
  const mapping = header.map(mapHeader);
  if (!mapping.includes("q_req") || !mapping.includes("p_req")) {
    throw new Error("Не найдены обязательные колонки 'Расход Q' и 'Давление P'");
  }
  const dataRows = rows.slice(1).filter((r) => r.some((c) => (c ?? "").trim() !== ""));
  return { header, mapping, dataRows };
}

// ---------------------------------------------------------------------------
// Превью и расчёт
// ---------------------------------------------------------------------------
export interface CsvPreviewError {
  row: number;
  message: string;
}

export interface CsvPreview {
  schema: "fan-batch-preview/v1";
  fileName: string;
  totalRows: number;
  validRows: number;
  columns: string[];
  firstRows: Record<string, string | number>[];
  errors: CsvPreviewError[];
}

export function parseCsvPreview(fileName: string, text: string): CsvPreview | { error: { code: string; message: string } } {
  let table: ParsedTable;
  try {
    table = parseTable(text);
  } catch (e) {
    return { error: { code: "INVALID_INPUT", message: String((e as Error).message) } };
  }
  const errors: CsvPreviewError[] = [];
  let valid = 0;
  table.dataRows.forEach((row, i) => {
    try {
      rowToPoint(table.mapping, row);
      valid++;
    } catch (e) {
      errors.push({ row: i + 1, message: String((e as Error).message) });
    }
  });
  const firstRows = table.dataRows.slice(0, 3).map((row, i) => {
    const d: Record<string, string | number> = { row: i + 1 };
    table.mapping.forEach((key, j) => {
      if (key) d[key] = (row[j] ?? "").trim();
    });
    return d;
  });
  return {
    schema: "fan-batch-preview/v1",
    fileName,
    totalRows: table.dataRows.length,
    validRows: valid,
    columns: table.header.map((h) => h.trim()),
    firstRows,
    errors: errors.slice(0, 20),
  };
}

const SLIM_KEYS = [
  "model", "series", "size", "dn", "d_over_dn", "max_n", "q_work", "p_work",
  "d_reg_pa", "eta_req", "f_hz", "n_rpm", "n_in_w", "motor", "vfd", "mass",
] as const;

export interface BatchBest {
  model: string;
  series: string;
  size: number;
  dn: number | null;
  d_over_dn: number | null;
  max_n: number;
  q_work: number;
  p_work: number;
  d_reg_pa: number;
  eta_req: number;
  f_hz: number | null;
  n_rpm: number | null;
  n_in_w: number | null;
  motor: MotorInfo | null;
  vfd: VfdInfo | null;
  mass: number | null;
}

export interface BatchRow {
  index: number;
  ok: boolean;
  error?: { code: string; message: string; row: number };
  q_req?: number;
  p_req?: number;
  pressure_type?: PressureType;
  regulation_mode?: RegulationMode;
  d_reg_max?: number;
  t_air?: number;
  freq_min_hz?: number;
  freq_max_hz?: number;
  system?: string;
  comment?: string;
  total?: number;
  passed?: number;
  best?: BatchBest | null;
}

export interface BatchResult {
  schema: "fan-batch/v1";
  fileName: string;
  count: number;
  passed: number;
  rows: BatchRow[];
  error?: { code: string; message: string };
}

function slim(r: ResultItem): BatchBest {
  const out: Record<string, unknown> = {};
  for (const k of SLIM_KEYS) out[k] = r[k];
  return out as unknown as BatchBest;
}

/** Расчёт всех строк (run_once.py: run_batch). Бросает только при ошибке таблицы. */
export function runBatch(fileName: string, text: string): BatchResult {
  let table: ParsedTable;
  try {
    table = parseTable(text);
    if (table.dataRows.length > MAX_BATCH_ROWS) {
      throw new Error(`Слишком много строк (максимум ${MAX_BATCH_ROWS})`);
    }
  } catch (e) {
    return {
      schema: "fan-batch/v1", fileName, count: 0, passed: 0, rows: [],
      error: { code: "INVALID_INPUT", message: String((e as Error).message) },
    };
  }

  const outRows: BatchRow[] = [];
  table.dataRows.forEach((row, idx) => {
    const i = idx + 1;
    let point: BatchPoint;
    try {
      point = rowToPoint(table.mapping, row);
    } catch (e) {
      outRows.push({ index: i, ok: false, error: { code: "INVALID_INPUT", message: String((e as Error).message), row: i } });
      return;
    }
    const res = runSelection(point);
    if (res.error || !res.query || !res.summary || !res.results) {
      const err = res.error ?? { code: "CALC_ERROR", message: "ошибка" };
      outRows.push({ index: i, ok: false, system: point.system, error: { code: err.code, message: err.message, row: i } });
      return;
    }
    const q = res.query;
    const passedList = res.results.filter((r) => r.passed);
    outRows.push({
      index: i,
      ok: true,
      q_req: q.q_req,
      p_req: q.p_req,
      pressure_type: q.pressure_type,
      regulation_mode: q.regulation_mode,
      d_reg_max: q.d_reg_max,
      t_air: q.t_air,
      freq_min_hz: q.freq_min_hz,
      freq_max_hz: q.freq_max_hz,
      system: point.system,
      comment: point.comment,
      total: res.summary.total,
      passed: res.summary.passed,
      best: passedList.length ? slim(passedList[0]) : null,
    });
  });

  const passed = outRows.filter((r) => r.ok && r.best).length;
  return { schema: "fan-batch/v1", fileName, count: table.dataRows.length, passed, rows: outRows };
}

/** Умолчания для записи истории — как в клиенте плагина. */
export const DEFAULTS = {
  dRegMax: CFG.default_d_reg_max_pa,
  tAir: 20,
  fMin: CFG.vfd.f_min_hz_default,
  fMax: CFG.vfd.f_max_hz_default,
} as const;
