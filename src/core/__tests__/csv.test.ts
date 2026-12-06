import { describe, expect, it } from "vitest";
import {
  CSV_TEMPLATE,
  decodeCsv,
  mapHeader,
  normNum,
  parseCsv,
  parseCsvPreview,
  parseMode,
  parsePressure,
  parseTable,
  rowToPoint,
  runBatch,
} from "../csv";

const enc = (s: string) => new TextEncoder().encode(s); // utf-8

/** CP1251-буфер: кириллица «П1» = 0xCF 0x31. */
const cp1251 = new Uint8Array([0xcf, 0x31, 0x3b, 0x37, 0x35, 0x30, 0x30, 0x3b, 0x37, 0x30, 0x30]);

describe("CSV: декодирование", () => {
  it("utf-8 с BOM", () => {
    expect(decodeCsv(enc("\uFEFFП1;7500;700").buffer)).toContain("П1;7500;700");
  });
  it("fallback windows-1251 для не-UTF-8 байтов", () => {
    expect(decodeCsv(cp1251.buffer)).toBe("П1;7500;700");
  });
});

describe("CSV: разбор таблицы", () => {
  it("разделяет по ';' и убирает BOM", () => {
    expect(parseCsv("\uFEFFa;b\r\n1;2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("кавычки, экранирование \"\" и перенос внутри поля", () => {
    expect(parseCsv('a;"x""y\nz";c\n')).toEqual([["a", 'x"y\nz', "c"]]);
  });
  it("разделитель ',' если ';' нет в первой строке", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("пропускает пустые строки при разборе таблицы", () => {
    const t = parseTable("Q;P\n1;2\n\n3;4\n");
    expect(t.dataRows).toHaveLength(2);
  });
  it("пустой файл и отсутствие обязательных колонок — ошибки", () => {
    expect(() => parseTable("")).toThrow("Файл пуст");
    expect(() => parseTable("a;b\n1;2")).toThrow("Не найдены обязательные колонки");
  });
});

describe("CSV: заголовки и значения", () => {
  it("карта заголовков как в Python", () => {
    expect(mapHeader("Расход Q, м³/ч")).toBe("q_req");
    expect(mapHeader("Давление P, Па")).toBe("p_req");
    expect(mapHeader("Тип давления")).toBe("pressure_type");
    expect(mapHeader("Режим")).toBe("regulation_mode");
    expect(mapHeader("Дорегулирование ΔP, Па")).toBe("d_reg_max");
    expect(mapHeader("Температура, °C")).toBe("t_air");
    expect(mapHeader("f мин, Гц")).toBe("freq_min_hz");
    expect(mapHeader("f макс, Гц")).toBe("freq_max_hz");
    expect(mapHeader("Система")).toBe("system");
    expect(mapHeader("Комментарий")).toBe("comment");
    expect(mapHeader("Что-то другое")).toBeNull();
  });
  it("числа с запятой и пробелами", () => {
    expect(normNum("1 500,5")).toBe(1500.5);
    expect(normNum("")).toBeNull();
    expect(normNum("abc")).toBeNull();
  });
  it("тип давления и режим", () => {
    expect(parsePressure("Статическое")).toBe("STATIC");
    expect(parsePressure("полное")).toBe("FULL");
    expect(parseMode("ЧРП")).toBe("VFD");
    expect(parseMode("Сравнение")).toBe("COMPARE");
    expect(parseMode("")).toBe("THROTTLE");
  });
  it("строка без Q/P → ошибка; Сравнение → ошибка", () => {
    const m = ["system", "q_req", "p_req", "regulation_mode"];
    expect(() => rowToPoint(m, ["s", "0", "700", ""])).toThrow("задайте положительные Q и P");
    expect(() => rowToPoint(m, ["s", "7500", "700", "Сравнение"])).toThrow("Сравнение доступно только в единичном подборе");
  });
});

describe("CSV: превью и массовый подбор", () => {
  it("шаблон: 2 строки, обе корректны", () => {
    const p = parseCsvPreview("t.csv", CSV_TEMPLATE);
    expect("error" in p).toBe(false);
    const preview = p as Exclude<typeof p, { error: unknown }>;
    expect(preview.totalRows).toBe(2);
    expect(preview.validRows).toBe(2);
    expect(preview.columns[0]).toBe("Система");
    expect(preview.firstRows[0].q_req).toBe("7500");
  });
  it("ошибки в строках попадают в превью, остальные считаются", () => {
    const text = "Система;Q;P;Режим\nA;7500;700;Дроссельное\nB;0;700;Дроссельное\nC;12000;850;ЧРП\n";
    const p = parseCsvPreview("x.csv", text);
    const preview = p as Exclude<typeof p, { error: unknown }>;
    expect(preview.totalRows).toBe(3);
    expect(preview.validRows).toBe(2);
    expect(preview.errors).toEqual([{ row: 2, message: "задайте положительные Q и P" }]);

    const b = runBatch("x.csv", text);
    expect(b.count).toBe(3);
    expect(b.rows[1]).toMatchObject({ index: 2, ok: false });
    expect(b.rows[0].ok).toBe(true);
    expect(b.rows[2]).toMatchObject({ ok: true, regulation_mode: "VFD" });
  });
  it("массовый подбор шаблона: 2 строки ok, у ЧРП-строки есть ЧРП", () => {
    const b = runBatch("t.csv", CSV_TEMPLATE);
    expect(b.count).toBe(2);
    expect(b.passed).toBe(2);
    expect(b.rows.every((r) => r.ok)).toBe(true);
    expect(b.rows[0].best!.model).toMatch(/^ВР 86-77/);
    expect(b.rows[1].best!.vfd).not.toBeNull();
  });
  it("слишком много строк", () => {
    const rows = Array.from({ length: 5001 }, (_, i) => `s${i};7500;700`).join("\n");
    const b = runBatch("big.csv", `Система;Q;P\n${rows}\n`);
    expect(b.error?.message).toContain("Слишком много строк");
  });
});
