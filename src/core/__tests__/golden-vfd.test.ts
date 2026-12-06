import { describe, expect, it } from "vitest";
import goldenVfd from "../../../data/golden_vfd.json";
import { runSelection, runComparison } from "../select";

/** Фикстура data/golden_vfd.json: ЧРП-расчёты Python-ядра с f/n/N вх/ЧРП. */
type GoldenVfd = {
  version: number;
  points: {
    query: Record<string, unknown>;
    summary: { total: number; passed: number; best_model: string | null };
    passed: {
      model: string;
      d_reg_pa: number;
      eta_req: number;
      n_shaft_with_margin_w: number;
      motor: { name: string; n_kw: number; n_rpm: number; i_nom: number | null } | null;
      f_hz: number;
      n_rpm: number;
      n_in_w: number;
      vfd: { model: string; p_kw: number; i_nom_a: number; u_in: string; phase: string } | null;
    }[];
  }[];
};

const fixture = goldenVfd as unknown as GoldenVfd;

describe("golden_vfd.json — ЧРП-режим, паритет с Python", () => {
  it("5 точек, ожидаемые passed 7/4/5/0/3", () => {
    expect(fixture.points.map((p) => p.summary.passed)).toEqual([7, 4, 5, 0, 3]);
  });

  for (const pt of fixture.points) {
    const q = pt.query;
    const label = `${q.q_req}/${q.p_req}/${q.pressure_type}/f ${q.freq_min_hz}–${q.freq_max_hz}`;
    it(`ЧРП: ${label}`, () => {
      const res = runSelection({ ...q, regulation_mode: "VFD" });
      expect(res.error, JSON.stringify(res.error)).toBeUndefined();
      expect(res.summary!.total).toBe(pt.summary.total);
      expect(res.summary!.passed).toBe(pt.summary.passed);
      expect(res.summary!.best_model).toBe(pt.summary.best_model);

      const passed = res.results!.filter((r) => r.passed);
      expect(passed).toHaveLength(pt.passed.length);
      passed.forEach((got, i) => {
        const want = pt.passed[i];
        expect(got.model, `#${i}`).toBe(want.model);
        expect(Math.abs(got.eta_req - want.eta_req)).toBeLessThan(1e-3);
        expect(Math.abs(got.n_shaft_with_margin_w - want.n_shaft_with_margin_w)).toBeLessThan(0.01);
        expect(got.motor).toEqual(want.motor);
        expect(Math.abs(got.f_hz! - want.f_hz)).toBeLessThan(0.01);
        expect(Math.abs(got.n_rpm! - want.n_rpm)).toBeLessThan(0.01);
        expect(Math.abs(got.n_in_w! - want.n_in_w)).toBeLessThan(0.01);
        expect(got.vfd).toEqual(want.vfd);
        expect(got.d_reg_pa).toBe(0);
        expect(got.regulation_mode).toBe("VFD");
      });
    });
  }

  it("сортировка ЧРП — по потребляемой мощности", () => {
    const res = runSelection({ q_req: 7500, p_req: 700, regulation_mode: "VFD" });
    const nIn = res.results!.filter((r) => r.passed).map((r) => r.n_in_w!);
    for (let i = 1; i < nIn.length; i++) expect(nIn[i]).toBeGreaterThanOrEqual(nIn[i - 1]);
  });

  it("перекрут > 50 Гц даёт предупреждение", () => {
    const res = runSelection({ q_req: 7500, p_req: 700, regulation_mode: "VFD", freq_max_hz: 60 });
    const withWarn = res.results!.filter((r) => r.f_hz !== null && r.f_hz > 50);
    if (withWarn.length) {
      expect(withWarn[0].warnings.some((w) => w.startsWith("Перекрут"))).toBe(true);
    }
  });

  it("сравнение возвращает обе части с той же сводкой", () => {
    const c = runComparison({ q_req: 7500, p_req: 700, pressure_type: "FULL" });
    expect(c.schema).toBe("fan-compare/v1");
    expect(c.throttle!.summary.passed).toBe(6);
    expect(c.vfd!.summary.passed).toBe(7);
    expect(c.query?.regulation_mode).toBe("THROTTLE");
  });
});
