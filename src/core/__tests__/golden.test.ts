import { describe, expect, it } from "vitest";
import golden from "../../../data/golden.json";
import { FANS, MOTORS, CATALOG } from "../data";
import { runSelection, catalogLookup } from "../select";

/** Фикстура data/golden.json — тот же исполняемый контракт, что и в Python-ядре. */
type Golden = {
  version: number;
  points: {
    query: Record<string, unknown>;
    summary?: { total: number; passed: number; best_model: string | null; best_d_reg_pa: number | null };
    passed?: {
      model: string;
      d_reg_pa: number;
      eta_req: number;
      n_shaft_with_margin_w: number;
      motor: { name: string; n_kw: number; n_rpm: number; i_nom: number | null } | null;
    }[];
    error?: { code: string; message: string };
  }[];
};

const fixture = golden as unknown as Golden;

describe("golden.json — паритет с Python-ядром", () => {
  it("справочники загружены в ожидаемых объёмах", () => {
    expect(FANS).toHaveLength(54);
    expect(MOTORS).toHaveLength(55);
    expect(CATALOG).toHaveLength(24);
  });

  it("фикстура содержит 14 точек, включая ЧРП", () => {
    expect(fixture.version).toBe(1);
    expect(fixture.points).toHaveLength(14);
    expect(fixture.points.filter((p) => p.query.regulation_mode === "VFD")).toHaveLength(3);
  });

  for (const pt of fixture.points) {
    const label = `${pt.query.q_req}/${pt.query.p_req}/${pt.query.pressure_type}/${pt.query.regulation_mode ?? "THROTTLE"}`;
    it(`сводка и прошедшие: ${label}`, () => {
      const res = runSelection(pt.query);
      expect(res.error, JSON.stringify(res.error)).toBeUndefined();
      const s = res.summary!;
      const exp = pt.summary!;
      expect(s.total).toBe(exp.total);
      expect(s.passed).toBe(exp.passed);
      expect(s.best_model).toBe(exp.best_model);
      if (exp.best_d_reg_pa === null) expect(s.best_d_reg_pa).toBeNull();
      else expect(Math.abs(s.best_d_reg_pa! - exp.best_d_reg_pa)).toBeLessThan(0.01);

      const passed = res.results!.filter((r) => r.passed);
      const expPassed = pt.passed ?? [];
      expect(passed).toHaveLength(expPassed.length);
      passed.forEach((got, i) => {
        const want = expPassed[i];
        expect(got.model, `#${i} ${got.model}`).toBe(want.model);
        expect(Math.abs(got.d_reg_pa - want.d_reg_pa)).toBeLessThan(0.01);
        expect(Math.abs(got.eta_req - want.eta_req)).toBeLessThan(1e-3);
        expect(Math.abs(got.n_shaft_with_margin_w - want.n_shaft_with_margin_w)).toBeLessThan(0.01);
        expect(got.motor).toEqual(want.motor);
      });
    });
  }

  it("эталон 7500/700: ВР 86-77-8(0.9DN)/1000, ΔP 125.09, двигатель 112MB6", () => {
    const res = runSelection({ q_req: 7500, p_req: 700, pressure_type: "FULL" });
    const best = res.results!.find((r) => r.passed)!;
    expect(best.model).toBe("ВР 86-77-8(0.9DN)-Y-X/1000");
    expect(best.d_reg_pa).toBeCloseTo(125.09, 2);
    expect(best.motor).toEqual({ name: "112MB6", n_kw: 4, n_rpm: 1000, i_nom: null });
    // каталожное обогащение
    expect(best.dims.D).toBeGreaterThan(0);
    expect(best.mass).toBeGreaterThan(0);
    expect(best.executions.length).toBeGreaterThan(0);
    expect(best.noise_body_dba).toBeNull();
  });

  it("каждый результат несёт точки кривой и warnings", () => {
    const res = runSelection({ q_req: 7500, p_req: 700 });
    for (const r of res.results!) {
      expect(r.curve.q_points.length).toBeGreaterThan(0);
      expect(Array.isArray(r.warnings)).toBe(true);
    }
  });
});

describe("catalog_lookup", () => {
  it("фильтрует по серии и DN", () => {
    const { count, items } = catalogLookup({ series: ["ВР 86-77"], dn: 6.3 });
    expect(count).toBeGreaterThan(0);
    for (const it of items) {
      expect(it.series).toBe("ВР 86-77");
      expect(Math.abs(it.dn - 6.3)).toBeLessThan(1e-6);
    }
  });
});
