import { describe, expect, it } from "vitest";
import { fitCurve } from "../engine";
import { FANS } from "../data";
import { polyfit, polyval, pyRound } from "../polyfit";

describe("polyfit — замена np.polyfit", () => {
  it("МНК степени 6 проходит близко к опорным точкам (остаток < 0.5 % диапазона)", () => {
    const fan = FANS.find((f) => f.q_points.length >= 10)!;
    const c = fitCurve(fan.q_points, fan.p_points, 6);
    const span = Math.max(...fan.p_points.map(Math.abs)) || 1;
    for (let i = 0; i < fan.q_points.length; i++) {
      expect(Math.abs(polyval(c, fan.q_points[i]) - fan.p_points[i])).toBeLessThan(span * 5e-3);
    }
  });

  it("понижает степень, если точек меньше degree+1", () => {
    const xs = [1, 2, 3, 4, 5, 6];
    expect(polyfit(xs, xs.map((x) => x * x), 6)).toHaveLength(6);
  });

  it("линейная функция восстанавливается точно", () => {
    const c = polyfit([0, 1, 2, 3], [2, 5, 8, 11], 3);
    expect(polyval(c, 10)).toBeCloseTo(32, 9);
    expect(polyval(c, 0)).toBeCloseTo(2, 9);
  });

  it("pyRound округляет как Python round", () => {
    expect(pyRound(125.091, 2)).toBe(125.09);
    expect(pyRound(0.62925, 4)).toBe(0.6292);
    expect(pyRound(47.5, 1)).toBe(47.5);
  });
});
