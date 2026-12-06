import type { ReactNode } from "react";
import { fmt, fmtDims, fmtList } from "../format";
import type { ResultItem, SelectionKind } from "../core/types";

interface PinCardProps {
  pinned: { model: string; mode: SelectionKind; t: ResultItem | null; v: ResultItem | null } | null;
  modeLabel: string;
}

/** Карточка зафиксированного вентилятора (клиент плагина: PinCard). */
export default function PinCard({ pinned, modeLabel }: PinCardProps) {
  if (!pinned) return null;
  const t = pinned.t && pinned.t.passed ? pinned.t : null;
  const v = pinned.v && pinned.v.passed ? pinned.v : null;
  const motorT = (t && t.motor) || null;
  const motorV = (v && v.motor) || null;
  const vfd = (v && v.vfd) || null;
  const source: ResultItem = v || t || ({} as ResultItem);

  const kv = (label: string, value: ReactNode) => (
    <div className="fs-kv-item" key={label}>
      <span className="fs-kv-label">{label}:</span>
      <span className="fs-kv-value">{value}</span>
    </div>
  );
  const motorText = (m: typeof motorT) => (m ? m.name + (m.n_kw != null ? " · " + fmt(m.n_kw, 1) + " кВт" : "") : "—");

  const items: ReactNode[] = [];
  items.push(kv("Серия", source.series || "—"));
  if (source.dn != null) items.push(kv("DN", fmt(source.dn, 0)));
  if (source.d_over_dn != null) items.push(kv("D/DN", fmt(source.d_over_dn, 3)));
  items.push(kv("n max, об/мин", fmt(source.max_n, 0)));
  if (t) {
    items.push(kv("ΔP (дроссель), Па", fmt(t.d_reg_pa, 1)));
    items.push(kv("КПД (дроссель), %", fmt(t.eta_req * 100, 1)));
    items.push(kv("Двигатель (дроссель)", motorText(motorT)));
  }
  if (v) {
    items.push(kv("f (ЧРП), Гц", fmt(v.f_hz, 2)));
    items.push(kv("n (ЧРП), об/мин", fmt(v.n_rpm, 0)));
    items.push(kv("КПД (ЧРП), %", fmt(v.eta_req * 100, 1)));
    items.push(kv("Двигатель (ЧРП)", motorText(motorV)));
    items.push(kv("ЧРП", vfd ? vfd.model : "—"));
    items.push(kv("N вх, кВт", fmt(v.n_in_w !== null ? v.n_in_w / 1000 : null, 2)));
  }
  if (source.warnings && source.warnings.length) {
    items.push(kv("Предупреждения", source.warnings.join("; ")));
  }
  items.push(kv("Масса, кг", fmt(source.mass, 1)));
  items.push(kv("Габариты", fmtDims(source.dims)));
  items.push(kv("Исполнения", fmtList(source.executions)));

  return (
    <div className="fs-pin-card">
      <div className="fs-pin-title">
        <span>{source.model}</span>
        <span className="fs-pin-badge">{modeLabel}</span>
      </div>
      <div className="fs-kv">{items}</div>
    </div>
  );
}
