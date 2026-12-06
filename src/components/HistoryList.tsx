import { historyTitle, tsLabel } from "../format";
import type { HistoryEntry } from "../history";

interface Props {
  history: HistoryEntry[];
  storageError: string | null;
  onRestore: (e: HistoryEntry) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}

type Block =
  | { type: "single"; single: HistoryEntry; ts: number }
  | { type: "group"; group: { key: string; fileName: string; entries: HistoryEntry[]; ts: number }; ts: number };

/** Одиночные записи вперемешку с группами CSV, отсортированные по времени (клиент плагина). */
function buildHistoryBlocks(history: HistoryEntry[]): Block[] {
  const blocks: Block[] = [];
  const byFile = new Map<string, { key: string; fileName: string; entries: HistoryEntry[]; ts: number }>();
  history.forEach((e) => {
    if (e.kind === "bulk") {
      const key = e.fileName || e.batchId || "batch-" + e.id;
      let g = byFile.get(key);
      if (!g) {
        g = { key, fileName: e.fileName || "CSV", entries: [], ts: 0 };
        byFile.set(key, g);
      }
      g.entries.push(e);
      if (e.ts > g.ts) g.ts = e.ts;
    } else {
      blocks.push({ type: "single", single: e, ts: e.ts || 0 });
    }
  });
  byFile.forEach((g) => {
    g.entries.sort((a, b) => (a.row || 0) - (b.row || 0));
    blocks.push({ type: "group", group: g, ts: g.ts || 0 });
  });
  blocks.sort((a, b) => b.ts - a.ts);
  return blocks;
}

export default function HistoryList({ history, storageError, onRestore, onDelete, onClear }: Props) {
  const blocks = buildHistoryBlocks(history);
  return (
    <div className="fs-history">
      <div className="fs-history-head">
        <h3 className="fs-history-title">Выполненные подборы ({history.length})</h3>
        {history.length > 0 && (
          <button className="fs-btn-ghost" type="button" onClick={onClear}>Очистить</button>
        )}
      </div>
      {storageError && <div className="fs-error">{storageError}</div>}
      {blocks.length === 0 ? (
        <div className="fs-empty">История пуста. Выполните подбор — результат попадёт сюда автоматически.</div>
      ) : (
        <ul className="fs-history-list">
          {blocks.map((b, i) => {
            if (i > 0 && blocks[i - 1].type !== b.type) {
              return [
                <li key={"divider-" + i} className="fs-history-divider" aria-hidden="true" />,
                renderBlock(b, i, onRestore, onDelete),
              ];
            }
            return renderBlock(b, i, onRestore, onDelete);
          })}
        </ul>
      )}
      <div className="fs-hint">История хранится в этом браузере (localStorage) и не переносится вместе с файлом.</div>
    </div>
  );
}

function renderBlock(b: Block, i: number, onRestore: (e: HistoryEntry) => void, onDelete: (id: string) => void) {
  if (b.type === "single") {
    return <li key={b.single.id} className="fs-history-item">{itemContent(b.single, onRestore, onDelete)}</li>;
  }
  const g = b.group;
  return (
    <li key={"g-" + g.key + "-" + i} className="fs-history-group">
      <details>
        <summary className="fs-history-group-title">📄 {g.fileName} · {g.entries.length} точек</summary>
        <ul className="fs-history-sublist">
          {g.entries.map((e) => (
            <li key={e.id} className="fs-history-item">{itemContent(e, onRestore, onDelete)}</li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function itemContent(e: HistoryEntry, onRestore: (e: HistoryEntry) => void, onDelete: (id: string) => void) {
  return (
    <>
      <span className="fs-history-ts">{tsLabel(e.ts)}</span>
      <span className="fs-history-main">
        {historyTitle(e)}
        {e.pinnedModel ? (
          <span>
            {" → "}
            <span className="fs-history-pin">{e.pinnedModel}</span>
          </span>
        ) : null}
        {e.kind === "bulk" ? <span className="fs-history-file"> · №{e.row}</span> : null}
      </span>
      <button className="fs-btn-ghost" type="button" onClick={() => onRestore(e)}>Восстановить</button>
      <button className="fs-btn-ghost" type="button" title="Удалить запись" onClick={() => onDelete(e.id)}>×</button>
    </>
  );
}
