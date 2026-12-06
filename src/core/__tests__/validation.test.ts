import { describe, expect, it } from "vitest";
import { runSelection } from "../select";

const INVALID = (payload: unknown, fragment: string) => {
  const res = runSelection(payload);
  expect(res.error?.code).toBe("INVALID_INPUT");
  expect(res.error?.message).toContain(fragment);
};

describe("строгая валидация входа (решение P0-3)", () => {
  it("отсутствующее обязательное поле", () => INVALID({ q_req: 7500 }, "Поле 'p_req' обязательно"));
  it("не число", () => INVALID({ q_req: "abc", p_req: 700 }, "должно быть числом"));
  it("булево значение — не число", () => INVALID({ q_req: true, p_req: 700 }, "должно быть числом"));
  it("NaN и бесконечность отклоняются", () => {
    INVALID({ q_req: NaN, p_req: 700 }, "конечным");
    INVALID({ q_req: Infinity, p_req: 700 }, "конечным");
  });
  it("границы cfg.validation: Q 100–100000, P 10–10000", () => {
    INVALID({ q_req: 99, p_req: 700 }, "вне допустимого диапазона");
    INVALID({ q_req: 7500, p_req: 10001 }, "вне допустимого диапазона");
    expect(runSelection({ q_req: 100, p_req: 10 }).error).toBeUndefined();
  });
  it("неизвестные pressure_type / regulation_mode", () => {
    INVALID({ q_req: 7500, p_req: 700, pressure_type: "FOO" }, "должно быть одним из");
    INVALID({ q_req: 7500, p_req: 700, regulation_mode: "turbo" }, "должно быть одним из");
  });
  it("синонимы принимаются, в т.ч. русские значения enum", () => {
    expect(runSelection({ q_req: 7500, p_req: 700, pressure_type: "Статическое" }).error).toBeUndefined();
    expect(runSelection({ q_req: 7500, p_req: 700, pressure_type: "static" }).error).toBeUndefined();
    expect(runSelection({ q_req: 7500, p_req: 700, regulation_mode: "чрп" }).error).toBeUndefined();
  });
  it("d_reg_max < 0 и freq_max <= freq_min", () => {
    INVALID({ q_req: 7500, p_req: 700, d_reg_max: -1 }, "должно быть >= 0");
    INVALID({ q_req: 7500, p_req: 700, freq_min_hz: 30, freq_max_hz: 30 }, "должно быть больше");
  });
  it("фильтры sizes/rpms должны быть числами", () => {
    INVALID({ q_req: 7500, p_req: 700, rpms: ["a"] }, "Поле 'rpms'");
  });
  it("не объект", () => INVALID([1, 2], "JSON-объектом"));
});
