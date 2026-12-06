// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import App from "../App";
import { STORAGE_KEY } from "../history";

/** Дымовой тест UI: форма → расчёт → таблица/карточка → история в localStorage. */
async function renderApp() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  return { container, root };
}

const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ");
const submit = () =>
  act(async () => {
    document.querySelector("form.fs-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const click = (el: Element) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
const byText = (el: Element, label: string) =>
  Array.from(el.querySelectorAll("button, summary, option")).find((b) => (b.textContent ?? "").trim() === label)!;

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  document.body.innerHTML = "";
});

it("подбор по умолчанию 7500/700: лучший ВР 86-77-8(0.9DN)/1000, 6 из 10, история записана", async () => {
  const { container } = await renderApp();
  await submit();
  const t = text(container);
  expect(t).toContain("Дроссельное регулирование");
  expect(t).toContain("Прошло: 6 из 10");
  expect(t).toContain("ВР 86-77-8(0.9DN)-Y-X/1000");
  expect(t).toContain("112MB6 · 4.0 кВт");
  expect(t).toContain("Выполненные подборы (1)");
  const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ kind: "single", q: 7500, p: 700, mode: "THROTTLE", pinnedModel: "ВР 86-77-8(0.9DN)-Y-X/1000" });
});

it("режим ЧРП: 7 из 10, f = 41.45 Гц у лучшего, колонка ЧРП", async () => {
  const { container } = await renderApp();
  const select = document.querySelector("#fs-mode") as HTMLSelectElement;
  await act(async () => {
    select.value = "VFD";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await submit();
  const t = text(container);
  expect(t).toContain("Частотное регулирование (ЧРП)");
  expect(t).toContain("Прошло: 7 из 10");
  expect(t).toContain("41.45");
  expect(t).toContain("N вх, кВт");
});

it("сравнение: обе части и общая таблица", async () => {
  const { container } = await renderApp();
  const select = document.querySelector("#fs-mode") as HTMLSelectElement;
  await act(async () => {
    select.value = "COMPARE";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await submit();
  const t = text(container);
  expect(t).toContain("Сравнение ЧРП и дорегулирования");
  expect(t).toContain("Дроссельное: 6 из 10");
  expect(t).toContain("ЧРП: 7 из 10");
});

it("неверный ввод → ошибка, расчёт не запускается", async () => {
  const { container } = await renderApp();
  const q = document.querySelector("#fs-q") as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(q, "-5");
    q.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await submit();
  expect(text(container)).toContain("Введите положительные числа");
});

it("клик по строке фиксирует вентилятор и обновляет запись истории", async () => {
  const { container } = await renderApp();
  await submit();
  const rows = container.querySelectorAll("table.fs-table tbody tr");
  expect(rows.length).toBe(6);
  await click(rows[1]);
  const t = text(container);
  expect(t).toContain("Выполненные подборы (1)");
  const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
  expect(stored).toHaveLength(1);
});

it("массовый подбор по шаблону: 2 строки ok, история — группа CSV", async () => {
  const { container } = await renderApp();
  await click(byText(container, "Массовый подбор"));
  // подкладываем текст шаблона через файл-объект
  const template = "\uFEFFСистема;Комментарий;Расход Q, м³/ч;Давление P, Па;Тип давления;Режим;Дорегулирование ΔP, Па;Температура, °C;f мин, Гц;f макс, Гц\nП1;приток;7500;700;Полное;Дроссельное;1500;20;20;60\nП2;вытяжка;12000;850;Полное;ЧРП;1500;20;30;50\n";
  const file = new File([template], "test.csv", { type: "text/csv" });
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const t1 = text(container);
  expect(t1).toContain("Строк: 2 · корректных: 2");
  await click(byText(container, "Рассчитать"));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  const t = text(container);
  expect(t).toContain("test.csv · 2 точек · 2 прошло");
  const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
  expect(stored.filter((e: { kind: string }) => e.kind === "bulk")).toHaveLength(2);
});
