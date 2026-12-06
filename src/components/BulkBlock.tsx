import { bulkModeLabel, bulkRegText, fmt, workPointText } from "../format";
import type { BatchResult } from "../core/csv";

/** Массовый подбор: сворачиваемый блок с именем файла (клиент плагина: BulkBlock). */
export default function BulkBlock({ bulkResult }: { bulkResult: BatchResult | null }) {
  if (!bulkResult) return null;
  const rows = bulkResult.rows || [];
  const noMatch = rows.filter((r) => r.ok && !r.best).length;
  const errCount = rows.filter((r) => !r.ok).length;
  const title =
    (bulkResult.fileName || "CSV") +
    " · " + bulkResult.count + " точек · " +
    bulkResult.passed + " прошло" +
    (noMatch ? " · " + noMatch + " без подходящих" : "") +
    (errCount ? " · " + errCount + " ошибок" : "");

  const th = (label: string, numeric: boolean) => (
    <th key={label} className={numeric ? "fs-num" : ""}>{label}</th>
  );

  return (
    <details className="fs-block fs-bulk" open>
      <summary className="fs-bulk-summary">{title}</summary>
      <div className="fs-bulk-body">
        <table className="fs-table">
          <thead>
            <tr>
              {th("№", true)}
              {th("Система / Комментарий", false)}
              {th("Q, м³/ч", true)}
              {th("P, Па", true)}
              {th("Режим", false)}
              {th("Вентилятор", false)}
              {th("Рабочая точка (Q/P)", true)}
              {th("ΔP / f", false)}
              {th("Двигатель", false)}
              {th("ЧРП", false)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              if (!r.ok) {
                return (
                  <tr key={r.index} className="fs-bulk-err">
                    <td className="fs-num">{r.index}</td>
                    <td colSpan={9}>Ошибка: {(r.error && r.error.message) || "неизвестная"}</td>
                  </tr>
                );
              }
              const b = r.best;
              const sys = [r.system, r.comment].filter(Boolean).join(" — ") || "—";
              return (
                <tr key={r.index}>
                  <td className="fs-num">{r.index}</td>
                  <td>{sys}</td>
                  <td className="fs-num">{fmt(r.q_req, 0)}</td>
                  <td className="fs-num">{fmt(r.p_req, 0)}</td>
                  <td>{bulkModeLabel(r.regulation_mode)}</td>
                  <td>{b ? b.model : <span className="fs-miss">Нет подходящих</span>}</td>
                  <td className="fs-num">{b ? workPointText(b) : "—"}</td>
                  <td>{bulkRegText(r)}</td>
                  <td>{b && b.motor ? b.motor.name : "—"}</td>
                  <td>{b && b.vfd ? b.vfd.model : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
