/**
 * История подборов — localStorage (замена history.js хоста плагина).
 * Записи хранятся от новых к старым; размер ограничен числом записей и
 * длиной сериализации (лишнее отбрасывается с конца — там самое старое).
 */
import { useCallback, useEffect, useState } from "react";
import type { Filters, MotorInfo, PressureType, SelectionKind, VfdInfo } from "./core/types";

export const STORAGE_KEY = "fan-selector:history";
export const HISTORY_CAP = 5000;
/** Лимит сериализации в символах — с запасом под квоту localStorage браузеров. */
export const MAX_CHARS = 2_000_000;

export interface HistoryEntry {
  id: string;
  ts: number;
  kind: "single" | "bulk";
  q: number;
  p: number;
  pressure_type: PressureType;
  mode: SelectionKind;
  d_reg_max: number;
  t_air: number;
  freq_min_hz: number;
  freq_max_hz: number;
  system: string;
  comment: string;
  filters?: Filters;
  pinnedModel: string | null;
  d_reg_pa: number | null;
  f_hz: number | null;
  motor: MotorInfo | null;
  vfd: VfdInfo | null;
  batchId?: string;
  fileName?: string;
  row?: number;
}

export function newId(): string {
  return String(Date.now()) + Math.random().toString(16).slice(2, 6);
}

function isValidEntry(e: unknown): e is HistoryEntry {
  return !!e && typeof e === "object" && typeof (e as HistoryEntry).id === "string";
}

/** Обрезать до лимитов, отбрасывая с конца (самое старое). */
export function fit(list: HistoryEntry[]): HistoryEntry[] {
  const out = list.slice(0, HISTORY_CAP);
  while (out.length > 0 && JSON.stringify(out).length > MAX_CHARS) out.pop();
  return out;
}

export function upsert(all: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return fit([entry, ...all.filter((e) => e.id !== entry.id)]);
}

export function upsertMany(
  all: HistoryEntry[],
  incoming: HistoryEntry[],
  opts: { fileName?: string; replaceByFileName?: boolean } = {},
): HistoryEntry[] {
  const kept = opts.replaceByFileName ? all.filter((e) => e.fileName !== opts.fileName) : all;
  const ids = new Set(incoming.map((e) => e.id));
  return fit([...incoming, ...kept.filter((e) => !ids.has(e.id))]);
}

export function remove(all: HistoryEntry[], id: string | null | undefined): HistoryEntry[] {
  return id ? all.filter((e) => e.id !== id) : [];
}

// ---------------------------------------------------------------------------
// Адаптер хранилища
// ---------------------------------------------------------------------------
export function loadHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(isValidEntry) : [];
  } catch {
    return [];
  }
}

/** Бросает ошибку, если хранилище недоступно или переполнено. */
export function saveHistory(list: HistoryEntry[]): void {
  const text = JSON.stringify(list);
  if (text.length > MAX_CHARS) {
    throw new Error("История не сохранена: превышен размер хранилища браузера");
  }
  window.localStorage.setItem(STORAGE_KEY, text);
}

// ---------------------------------------------------------------------------
// Хук
// ---------------------------------------------------------------------------
export interface HistoryApi {
  history: HistoryEntry[];
  storageError: string | null;
  upsert: (entry: HistoryEntry) => void;
  upsertMany: (entries: HistoryEntry[], opts?: { fileName?: string; replaceByFileName?: boolean }) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export function useHistory(): HistoryApi {
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [storageError, setStorageError] = useState<string | null>(null);

  const apply = useCallback((next: HistoryEntry[]) => {
    setHistory(next);
    try {
      saveHistory(next);
      setStorageError(null);
    } catch (e) {
      setStorageError("История не сохранена: " + ((e as Error).message || "хранилище недоступно"));
    }
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) setHistory(loadHistory());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const doUpsert = useCallback((entry: HistoryEntry) => apply(upsert(history, entry)), [history, apply]);
  const doUpsertMany = useCallback(
    (entries: HistoryEntry[], opts?: { fileName?: string; replaceByFileName?: boolean }) =>
      apply(upsertMany(history, entries, opts)),
    [history, apply],
  );
  const doRemove = useCallback((id: string) => apply(remove(history, id)), [history, apply]);
  const doClear = useCallback(() => apply([]), [apply]);

  return { history, storageError, upsert: doUpsert, upsertMany: doUpsertMany, remove: doRemove, clear: doClear };
}

/** Ключ совпадения одиночных подборов (клиент плагина: isSameSingle). */
export function isSameSingle(a: HistoryEntry, b: HistoryEntry): boolean {
  const norm = (x: Filters | undefined) => JSON.stringify(x ?? {});
  return (
    a.kind === "single" &&
    a.q === b.q &&
    a.p === b.p &&
    (a.pressure_type || "FULL") === b.pressure_type &&
    (a.mode || "THROTTLE") === b.mode &&
    (a.d_reg_max ?? 1500) === b.d_reg_max &&
    (a.t_air ?? 20) === b.t_air &&
    (a.freq_min_hz ?? 20) === b.freq_min_hz &&
    (a.freq_max_hz ?? 60) === b.freq_max_hz &&
    (a.system || "") === b.system &&
    (a.comment || "") === b.comment &&
    norm(a.filters) === norm(b.filters)
  );
}
