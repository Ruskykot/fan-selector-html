import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { decodeCsv, downloadTemplate, MAX_FILE_BYTES, parseCsvPreview, runBatch, type BatchResult, type CsvPreview } from "./core/csv";
import { FANS } from "./core/data";
import { runComparison, runSelection } from "./core/select";
import type {
  CompareResponse,
  Filters,
  MotorInfo,
  PressureType,
  ResultItem,
  SelectionKind,
  SelectionResponse,
  VfdInfo,
} from "./core/types";
import { modeLabelText, numField } from "./format";
import { isSameSingle, newId, useHistory, type HistoryEntry } from "./history";
import BulkBlock from "./components/BulkBlock";
import CompareBlock from "./components/CompareBlock";
import HistoryList from "./components/HistoryList";
import PinCard from "./components/PinCard";
import ResultBlock from "./components/ResultBlock";
import type { PinnedRec, Sort } from "./components/Table";

/** Параметры формы, которыми построена показанная таблица / сохранена запись. */
interface Params {
  q: number;
  p: number;
  pt: PressureType;
  mode: SelectionKind;
  dRegMax: number;
  tAir: number;
  fMin: number;
  fMax: number;
  system: string;
  comment: string;
  filters: Filters;
}

interface RunOpts {
  save?: boolean;
  pinModel?: string | null;
}

const unique = <T,>(vals: T[]): T[] => Array.from(new Set(vals)).sort((a, b) => (a as number) - (b as number));
const SERIES_OPTIONS = unique(FANS.map((f) => f.series));
const DN_OPTIONS = unique(FANS.map((f) => f.dn).filter((d): d is number => d !== null));
const RPM_OPTIONS = unique(FANS.map((f) => f.max_n));

function fail(res: { error?: { code: string; message: string } }): void {
  if (res.error) throw new Error(res.error.code + ": " + res.error.message);
}

export default function App() {
  const [q, setQ] = useState("7500");
  const [p, setP] = useState("700");
  const [pt, setPt] = useState<PressureType>("FULL");
  const [mode, setMode] = useState<SelectionKind>("THROTTLE");
  const [dReg, setDReg] = useState("1500");
  const [tAir, setTAir] = useState("20");
  const [fMin, setFMin] = useState("20");
  const [fMax, setFMax] = useState("60");
  const [systemName, setSystemName] = useState("");
  const [comment, setComment] = useState("");
  const [filters, setFilters] = useState<Filters>({ series: [], sizes: [], rpms: [] });
  const [singleThrottle, setSingleThrottle] = useState<SelectionResponse | null>(null);
  const [singleVfd, setSingleVfd] = useState<SelectionResponse | null>(null);
  const [compare, setCompare] = useState<CompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>({ key: null, dir: "asc" });
  const [pinned, setPinned] = useState<PinnedRec | null>(null);
  const [selectionType, setSelectionType] = useState<"single" | "bulk">("single");
  const [bulkFile, setBulkFile] = useState<{ name: string; text: string } | null>(null);
  const [bulkPreview, setBulkPreview] = useState<CsvPreview | null>(null);
  const [bulkResult, setBulkResult] = useState<BatchResult | null>(null);
  const editOriginRef = useRef<HistoryEntry | null>(null);
  const lastQueryRef = useRef<{ modeKey: SelectionKind; params: Params } | null>(null);
  const hist = useHistory();

  interface Best {
    model: string | null;
    d_reg_pa: number | null;
    f_hz: number | null;
    motor: MotorInfo | null;
    vfd: VfdInfo | null;
    best: ResultItem | null;
  }
  interface CompareBest {
    model: string | null;
    d_reg_pa: number | null;
    f_hz: number | null;
    motor: MotorInfo | null;
    vfd: VfdInfo | null;
    t: ResultItem | null;
    v: ResultItem | null;
  }

  // ---- параметры и запрос ------------------------------------------------
  function currentParams(): Params {
    return {
      q: Number(q), p: Number(p), pt, mode,
      dRegMax: numField(dReg, 1500), tAir: numField(tAir, 20),
      fMin: numField(fMin, 20), fMax: numField(fMax, 60),
      system: systemName || "", comment: comment || "",
      filters: { series: [...filters.series], sizes: [...filters.sizes], rpms: [...filters.rpms] },
    };
  }

  function buildQuery(regMode: SelectionKind): Record<string, unknown> {
    return {
      q_req: Number(q),
      p_req: Number(p),
      pressure_type: pt,
      regulation_mode: regMode === "COMPARE" ? "THROTTLE" : regMode,
      d_reg_max: numField(dReg, 1500),
      t_air: numField(tAir, 20),
      freq_min_hz: numField(fMin, 20),
      freq_max_hz: numField(fMax, 60),
      ...(filters.series.length ? { series: filters.series } : {}),
      ...(filters.sizes.length ? { sizes: filters.sizes } : {}),
      ...(filters.rpms.length ? { rpms: filters.rpms } : {}),
    };
  }

  // ---- история -------------------------------------------------------------
  function singleEntry(model: string | null, dRegPa: number | null, fHz: number | null, motor: MotorInfo | null, vfd: VfdInfo | null, params?: Params): HistoryEntry {
    const P = params || currentParams();
    return {
      id: newId(), ts: Date.now(), kind: "single",
      q: P.q, p: P.p, pressure_type: P.pt, mode: P.mode,
      d_reg_max: P.dRegMax, t_air: P.tAir, freq_min_hz: P.fMin, freq_max_hz: P.fMax,
      system: P.system, comment: P.comment, filters: { ...P.filters },
      pinnedModel: model || null,
      d_reg_pa: dRegPa != null ? dRegPa : null,
      f_hz: fHz != null ? fHz : null,
      motor: motor || null, vfd: vfd || null,
    };
  }

  function saveSelection(model: string | null, dRegPa: number | null, fHz: number | null, motor: MotorInfo | null, vfd: VfdInfo | null, params?: Params) {
    const P = params || currentParams();
    const origin = editOriginRef.current;
    const base = {
      q: P.q, p: P.p, pressure_type: P.pt, mode: P.mode,
      d_reg_max: P.dRegMax, t_air: P.tAir, freq_min_hz: P.fMin, freq_max_hz: P.fMax,
      system: P.system, comment: P.comment, filters: { ...P.filters },
      pinnedModel: model || null,
      d_reg_pa: dRegPa != null ? dRegPa : null,
      f_hz: fHz != null ? fHz : null,
      motor: motor || null, vfd: vfd || null,
    };
    if (origin && origin.kind === "bulk") {
      // правка строки массового подбора: обновляем ту же запись
      hist.upsert({ ...origin, ...base });
      return;
    }
    const entry: HistoryEntry = { ...singleEntry(model, dRegPa, fHz, motor, vfd, P), ...base };
    // закрепление после «Восстановить» обновляет ту же запись, а не создаёт дубль
    if (origin && origin.kind !== "bulk") {
      entry.id = origin.id;
      entry.ts = origin.ts;
    } else {
      const same = hist.history.find((e) => isSameSingle(e, entry));
      if (same) {
        entry.id = same.id;
        entry.ts = same.ts;
      }
    }
    hist.upsert(entry);
  }

  function bestEntryValues(res: SelectionResponse | null, modeKey: "THROTTLE" | "VFD"): Best {
    const best: ResultItem | null = (res && res.results ? res.results : []).find((r) => r && r.passed) || null;
    if (!best) return { model: null, d_reg_pa: null, f_hz: null, motor: null, vfd: null, best };
    return {
      model: best.model,
      d_reg_pa: modeKey === "THROTTLE" && best.d_reg_pa != null ? best.d_reg_pa : null,
      f_hz: modeKey === "VFD" && best.f_hz != null ? best.f_hz : null,
      motor: best.motor || null,
      vfd: modeKey === "VFD" ? best.vfd || null : null,
      best,
    };
  }

  function compareBestFromResult(res: CompareResponse | null): CompareBest {
    const t = res && res.throttle ? res.throttle.results : [];
    const v = res && res.vfd ? res.vfd.results : [];
    const tBest = t.find((r) => r.passed) || null;
    const vBest = v.find((r) => r.passed) || null;
    // выбирается один вариант — по умолчанию дроссельный (не оба сразу)
    if (tBest) return { model: tBest.model, d_reg_pa: tBest.d_reg_pa, f_hz: null, motor: tBest.motor || null, vfd: null, t: tBest, v: null };
    if (vBest) return { model: vBest.model, d_reg_pa: null, f_hz: vBest.f_hz, motor: vBest.motor || null, vfd: vBest.vfd || null, t: null, v: vBest };
    return { model: null, d_reg_pa: null, f_hz: null, motor: null, vfd: null, t: null, v: null };
  }

  /** Объект «закреплено» для модели, если она есть в показанных результатах. */
  function findPinned(res: SelectionResponse | CompareResponse | null, modeKey: SelectionKind, model: string | null): PinnedRec | null {
    if (!model || !res) return null;
    const parts: ResultItem[][] =
      modeKey === "COMPARE" && "throttle" in res
        ? [res.throttle?.results ?? [], res.vfd?.results ?? []]
        : [(res as SelectionResponse).results ?? []];
    let src: ResultItem | null = null;
    for (const rows of parts) {
      const hit = rows.find((r) => r && r.passed && r.model === model);
      if (hit) {
        src = hit;
        break;
      }
    }
    if (!src) return null;
    const isVfd = src.regulation_mode === "VFD";
    return { model, mode: modeKey, t: isVfd ? null : src, v: isVfd ? src : null };
  }

  // ---- расчёт --------------------------------------------------------------
  function doRun(query: Record<string, unknown>, modeKey: SelectionKind, saveParams?: Params, opts?: RunOpts) {
    const o = opts || {};
    if (o.save !== false) editOriginRef.current = null;
    setError(null);
    setSingleThrottle(null);
    setSingleVfd(null);
    setCompare(null);
    setPinned(null);
    setSort({ key: null, dir: "asc" });
    lastQueryRef.current = { modeKey, params: saveParams || currentParams() };
    try {
      if (modeKey === "COMPARE") {
        const res = runComparison(query);
        fail(res);
        setCompare(res);
        const b = compareBestFromResult(res);
        const auto: PinnedRec | null = b.model ? { model: b.model, mode: "COMPARE", t: b.t, v: b.v } : null;
        setPinned(findPinned(res, modeKey, o.pinModel ?? null) || auto);
        if (o.save !== false) saveSelection(b.model, b.d_reg_pa, b.f_hz, b.motor, b.vfd, saveParams);
      } else if (modeKey === "VFD") {
        const res = runSelection({ ...query, regulation_mode: "VFD" });
        fail(res);
        setSingleVfd(res);
        const bv = bestEntryValues(res, "VFD");
        const auto: PinnedRec | null = bv.best ? { model: bv.best.model, mode: "VFD", t: null, v: bv.best } : null;
        setPinned(findPinned(res, modeKey, o.pinModel ?? null) || auto);
        if (o.save !== false) saveSelection(bv.model, bv.d_reg_pa, bv.f_hz, bv.motor, bv.vfd, saveParams);
      } else {
        const res = runSelection({ ...query, regulation_mode: "THROTTLE" });
        fail(res);
        setSingleThrottle(res);
        const bv = bestEntryValues(res, "THROTTLE");
        const auto: PinnedRec | null = bv.best ? { model: bv.best.model, mode: "THROTTLE", t: bv.best, v: null } : null;
        setPinned(findPinned(res, modeKey, o.pinModel ?? null) || auto);
        if (o.save !== false) saveSelection(bv.model, bv.d_reg_pa, bv.f_hz, bv.motor, bv.vfd, saveParams);
      }
    } catch (e) {
      setError("Не удалось выполнить подбор. " + ((e as Error).message || ""));
    }
  }

  function run() {
    if (selectionType !== "single") return;
    const qNum = Number(q);
    const pNum = Number(p);
    if (!Number.isFinite(qNum) || qNum <= 0 || !Number.isFinite(pNum) || pNum <= 0) {
      setError("Введите положительные числа для расхода и давления.");
      return;
    }
    const needsVfd = mode === "VFD" || mode === "COMPARE";
    const fMinNum = Number(fMin);
    const fMaxNum = Number(fMax);
    if (needsVfd && (!Number.isFinite(fMinNum) || !Number.isFinite(fMaxNum) || fMaxNum <= fMinNum)) {
      setError("Задайте корректный диапазон частоты: f_min < f_max.");
      return;
    }
    doRun(buildQuery(mode), mode);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    run();
  }

  function resetToDefaults() {
    setQ("7500"); setP("700"); setPt("FULL"); setMode("THROTTLE");
    setDReg("1500"); setTAir("20"); setFMin("20"); setFMax("60");
    setSystemName(""); setComment(""); setFilters({ series: [], sizes: [], rpms: [] });
    setSingleThrottle(null); setSingleVfd(null); setCompare(null);
    setLoading(false); setError(null); setSort({ key: null, dir: "asc" }); setPinned(null);
    setBulkFile(null); setBulkPreview(null); setBulkResult(null);
    editOriginRef.current = null; lastQueryRef.current = null;
  }

  function switchType(t: "single" | "bulk") {
    setSelectionType(t);
    setError(null); setPinned(null); setSort({ key: null, dir: "asc" });
    setSingleThrottle(null); setSingleVfd(null); setCompare(null); setBulkResult(null);
    editOriginRef.current = null; lastQueryRef.current = null;
  }

  function pinRow(pinnedRec: PinnedRec) {
    const ran = lastQueryRef.current;
    if (!ran) return;
    const form = currentParams();
    // таблица построена по ran.params; если числовые поля изменили — она уже не соответствует форме
    const keys: (keyof Params)[] = ["q", "p", "pt", "mode", "dRegMax", "tAir", "fMin", "fMax"];
    const stale = keys.some((k) => form[k] !== ran.params[k]) || JSON.stringify(form.filters) !== JSON.stringify(ran.params.filters);
    if (stale) {
      setError("Параметры изменены после расчёта. Выполните подбор заново, чтобы закрепить вариант.");
      return;
    }
    setPinned(pinnedRec);
    setError(null);
    const modeKey = ran.modeKey;
    // система и комментарий на расчёт не влияют — берутся актуальные из формы
    const P: Params = { ...ran.params, system: form.system, comment: form.comment };
    if (modeKey === "COMPARE") {
      const t = pinnedRec.t && pinnedRec.t.passed ? pinnedRec.t : null;
      const v = pinnedRec.v && pinnedRec.v.passed ? pinnedRec.v : null;
      const src = v || t;
      saveSelection(pinnedRec.model, t ? t.d_reg_pa : null, v ? v.f_hz : null, (src && src.motor) || null, v ? v.vfd || null : null, P);
    } else {
      const src = modeKey === "VFD" ? pinnedRec.v : pinnedRec.t;
      saveSelection(
        pinnedRec.model,
        modeKey === "THROTTLE" && src ? src.d_reg_pa : null,
        modeKey === "VFD" && src ? src.f_hz : null,
        src ? src.motor || null : null,
        modeKey === "VFD" && src ? src.vfd || null : null,
        P,
      );
    }
  }

  function restoreEntry(entry: HistoryEntry) {
    editOriginRef.current = entry;
    setSelectionType("single");
    setQ(String(entry.q)); setP(String(entry.p));
    setPt(entry.pressure_type || "FULL");
    setMode(entry.mode || "THROTTLE");
    setDReg(String(entry.d_reg_max != null ? entry.d_reg_max : 1500));
    setTAir(String(entry.t_air != null ? entry.t_air : 20));
    setFMin(String(entry.freq_min_hz != null ? entry.freq_min_hz : 20));
    setFMax(String(entry.freq_max_hz != null ? entry.freq_max_hz : 60));
    setSystemName(entry.system || ""); setComment(entry.comment || "");
    setFilters({ series: [...(entry.filters?.series ?? [])], sizes: [...(entry.filters?.sizes ?? [])], rpms: [...(entry.filters?.rpms ?? [])] });
    const params: Params = {
      q: entry.q, p: entry.p, pt: entry.pressure_type || "FULL", mode: entry.mode || "THROTTLE",
      dRegMax: entry.d_reg_max != null ? entry.d_reg_max : 1500,
      tAir: entry.t_air != null ? entry.t_air : 20,
      fMin: entry.freq_min_hz != null ? entry.freq_min_hz : 20,
      fMax: entry.freq_max_hz != null ? entry.freq_max_hz : 60,
      system: entry.system || "", comment: entry.comment || "",
      filters: { series: [...(entry.filters?.series ?? [])], sizes: [...(entry.filters?.sizes ?? [])], rpms: [...(entry.filters?.rpms ?? [])] },
    };
    doRun(
      {
        q_req: entry.q, p_req: entry.p, pressure_type: entry.pressure_type || "FULL",
        regulation_mode: entry.mode === "VFD" ? "VFD" : "THROTTLE",
        d_reg_max: params.dRegMax, t_air: params.tAir, freq_min_hz: params.fMin, freq_max_hz: params.fMax,
        ...(params.filters.series.length ? { series: params.filters.series } : {}),
        ...(params.filters.sizes.length ? { sizes: params.filters.sizes } : {}),
        ...(params.filters.rpms.length ? { rpms: params.filters.rpms } : {}),
      },
      entry.mode || "THROTTLE",
      params,
      { save: false, pinModel: entry.pinnedModel || null },
    );
  }

  // ---- массовый подбор -----------------------------------------------------
  async function onBulkFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    e.target.value = "";
    setPinned(null);
    setError(null);
    setBulkPreview(null);
    setBulkResult(null);
    if (file.size > MAX_FILE_BYTES) {
      setBulkFile(null);
      setError("Файл превышает 5 МБ.");
      return;
    }
    try {
      const text = decodeCsv(await file.arrayBuffer());
      const preview = parseCsvPreview(file.name, text);
      if ("error" in preview) throw new Error(preview.error.message);
      setBulkFile({ name: file.name, text });
      setBulkPreview(preview);
    } catch (err) {
      setBulkFile(null);
      setError("Не удалось прочитать файл. " + ((err as Error).message || ""));
    }
  }

  function runBulk() {
    if (!bulkFile) {
      setError("Сначала загрузите CSV-файл.");
      return;
    }
    setLoading(true);
    setError(null);
    setBulkResult(null);
    setPinned(null);
    const { name, text } = bulkFile;
    setTimeout(() => {
      try {
        const res = runBatch(name, text);
        if (res.error) throw new Error(res.error.message);
        setBulkResult(res);
        const batchId = "b-" + newId();
        const entries: HistoryEntry[] = [];
        (res.rows || []).forEach((row) => {
          if (!row.ok) return;
          const best = row.best || null;
          entries.push({
            id: newId(), ts: Date.now(), kind: "bulk", batchId,
            fileName: res.fileName || name, row: row.index,
            q: row.q_req!, p: row.p_req!,
            pressure_type: row.pressure_type || "FULL",
            mode: row.regulation_mode || "THROTTLE",
            d_reg_max: row.d_reg_max != null ? row.d_reg_max : 1500,
            t_air: row.t_air != null ? row.t_air : 20,
            freq_min_hz: row.freq_min_hz != null ? row.freq_min_hz : 20,
            freq_max_hz: row.freq_max_hz != null ? row.freq_max_hz : 60,
            system: row.system || "", comment: row.comment || "",
            pinnedModel: best ? best.model : null,
            d_reg_pa: best && best.d_reg_pa != null ? best.d_reg_pa : null,
            f_hz: best && best.f_hz != null ? best.f_hz : null,
            motor: best ? best.motor || null : null,
            vfd: best ? best.vfd || null : null,
          });
        });
        hist.upsertMany(entries, { fileName: res.fileName || name, replaceByFileName: true });
      } catch (err) {
        setError("Не удалось выполнить массовый подбор. " + ((err as Error).message || ""));
      } finally {
        setLoading(false);
      }
    }, 0);
  }

  // ---- рендер ----------------------------------------------------------------
  const isVfd = mode === "VFD";
  const isCompare = mode === "COMPARE";
  const showDreg = mode !== "VFD";
  const showFreq = mode === "VFD" || isCompare;
  const pinnedModel = pinned ? pinned.model : null;
  const modeLabel = modeLabelText(mode);
  const hasResult = !!(singleThrottle || singleVfd || compare || bulkResult);

  function toggle<T,>(arr: T[], value: T): T[] {
    return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];
  }

  function renderBody() {
    if (selectionType === "bulk") return <BulkBlock bulkResult={bulkResult} />;
    if (isCompare) return <CompareBlock compare={compare} sort={sort} onSort={setSort} onPin={pinRow} pinnedModel={pinnedModel} pinned={pinned} />;
    if (isVfd) return <ResultBlock result={singleVfd} modeKey="VFD" title="Частотное регулирование (ЧРП)" sort={sort} onSort={setSort} onPin={pinRow} pinnedModel={pinnedModel} />;
    return <ResultBlock result={singleThrottle} modeKey="THROTTLE" title="Дроссельное регулирование" sort={sort} onSort={setSort} onPin={pinRow} pinnedModel={pinnedModel} />;
  }

  const numInput = (id: string, value: string, onChange: (s: string) => void, step?: string) => (
    <input id={id} className="fs-input" type="number" min="0" step={step || "any"} value={value} onChange={(e) => onChange(e.target.value)} />
  );
  const field = (id: string, label: string, node: React.ReactNode) => (
    <div className="fs-field">
      <label className="fs-label" htmlFor={id}>{label}</label>
      {node}
    </div>
  );

  return (
    <div className="fs-panel">
      <div className="fs-inner">
        <h2 className="fs-title">Подбор радиального вентилятора</h2>
        <p className="fs-subtitle">ВР 86-77 · дроссельное и частотное (ЧРП) регулирование</p>

        <div className="fs-tabs">
          <button className={"fs-tab" + (selectionType === "single" ? " fs-tab-active" : "")} type="button" onClick={() => switchType("single")}>Единичный подбор</button>
          <button className={"fs-tab" + (selectionType === "bulk" ? " fs-tab-active" : "")} type="button" onClick={() => switchType("bulk")}>Массовый подбор</button>
        </div>

        {selectionType === "single" && (
          <form className="fs-form" onSubmit={onSubmit}>
            {field("fs-q", "Расход Q, м³/ч", numInput("fs-q", q, setQ))}
            {field("fs-p", "Давление P, Па", numInput("fs-p", p, setP))}
            {field("fs-pt", "Тип давления",
              <select id="fs-pt" className="fs-select" value={pt} onChange={(e) => setPt(e.target.value as PressureType)}>
                <option value="FULL">Полное</option>
                <option value="STATIC">Статическое</option>
              </select>)}
            {field("fs-mode", "Режим подбора",
              <select id="fs-mode" className="fs-select" value={mode} onChange={(e) => { setMode(e.target.value as SelectionKind); setSort({ key: null, dir: "asc" }); setPinned(null); }}>
                <option value="THROTTLE">Дроссельное</option>
                <option value="VFD">Частотное (ЧРП)</option>
                <option value="COMPARE">Сравнение ЧРП и дорегулирования</option>
              </select>)}
            {showDreg && field("fs-dreg", "Дорегулирование ΔP, Па", numInput("fs-dreg", dReg, setDReg))}
            {field("fs-tair", "Температура, °C", numInput("fs-tair", tAir, setTAir))}
            {showFreq && (
              <div className="fs-row">
                {field("fs-fmin", "f мин, Гц", numInput("fs-fmin", fMin, setFMin, "1"))}
                {field("fs-fmax", "f макс, Гц", numInput("fs-fmax", fMax, setFMax, "1"))}
              </div>
            )}
            <details className="fs-filters">
              <summary>Фильтры{filters.series.length + filters.sizes.length + filters.rpms.length ? " (" + (filters.series.length + filters.sizes.length + filters.rpms.length) + ")" : ""}</summary>
              <div className="fs-filters-body">
                <div className="fs-field">
                  <span className="fs-label">Серия</span>
                  {SERIES_OPTIONS.map((s) => (
                    <label key={s} className="fs-check">
                      <input type="checkbox" checked={filters.series.includes(s)} onChange={() => setFilters({ ...filters, series: toggle(filters.series, s) })} /> {s}
                    </label>
                  ))}
                </div>
                <div className="fs-field">
                  <span className="fs-label">Типоразмер DN</span>
                  <div className="fs-check-grid">
                    {DN_OPTIONS.map((d) => (
                      <label key={d} className="fs-check">
                        <input type="checkbox" checked={filters.sizes.includes(d)} onChange={() => setFilters({ ...filters, sizes: toggle(filters.sizes, d) })} /> {d}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="fs-field">
                  <span className="fs-label">Обороты, об/мин</span>
                  <div className="fs-check-grid">
                    {RPM_OPTIONS.map((r) => (
                      <label key={r} className="fs-check">
                        <input type="checkbox" checked={filters.rpms.includes(r)} onChange={() => setFilters({ ...filters, rpms: toggle(filters.rpms, r) })} /> {r}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div className="fs-hint">Пустые фильтры = без ограничений.</div>
            </details>
            <button className="fs-btn" type="submit" disabled={loading}>{loading ? "Расчёт…" : "Рассчитать"}</button>
          </form>
        )}

        {selectionType === "single" && (
          <div className="fs-block fs-info">
            <h3 className="fs-block-title">Информация о подборе</h3>
            <div className="fs-form">
              {field("fs-system", "Система", <input id="fs-system" className="fs-input fs-input-wide" type="text" value={systemName} onChange={(e) => setSystemName(e.target.value)} />)}
              {field("fs-comment", "Комментарий", <input id="fs-comment" className="fs-input fs-input-wide" type="text" value={comment} onChange={(e) => setComment(e.target.value)} />)}
            </div>
          </div>
        )}

        {selectionType === "bulk" && (
          <div className="fs-block">
            <h3 className="fs-block-title">Массовый подбор</h3>
            <div className="fs-form">
              <button className="fs-btn" type="button" onClick={downloadTemplate}>Скачать шаблон CSV</button>
              <label className="fs-btn fs-btn-file">
                Загрузить CSV
                <input type="file" accept=".csv,text/csv" onChange={onBulkFileChange} />
              </label>
              {bulkFile ? <span className="fs-bulk-file">{bulkFile.name}</span> : null}
              <button className="fs-btn" type="button" disabled={loading || !bulkFile} onClick={runBulk}>
                {loading ? "Расчёт…" : "Рассчитать"}
              </button>
            </div>
            {bulkPreview && !bulkResult && (
              <div className="fs-bulk-preview">
                <div className="fs-summary">
                  Строк: <b>{bulkPreview.totalRows}</b> · корректных: <b>{bulkPreview.validRows}</b>
                </div>
                {bulkPreview.errors.map((er) => (
                  <div className="fs-error" key={er.row}>Строка {er.row}: {er.message}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {error && <div className="fs-error">{error}</div>}
        {renderBody()}
        <PinCard pinned={pinned} modeLabel={modeLabel} />

        {hasResult && (
          <div className="fs-next">
            <button className="fs-btn fs-btn-next" type="button" onClick={resetToDefaults}>+ Следующий подбор</button>
          </div>
        )}

        <HistoryList
          history={hist.history}
          storageError={hist.storageError}
          onRestore={restoreEntry}
          onDelete={hist.remove}
          onClear={hist.clear}
        />
      </div>
    </div>
  );
}
