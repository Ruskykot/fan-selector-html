// Проверка автономности собранного fan-selector.html: файл не должен загружать
// ни один внешний ресурс и должен содержать само приложение.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, "fan-selector.html");
const MAX_BYTES = 1.5 * 1024 * 1024;

if (!exists(file)) fail("файл fan-selector.html не найден — выполните pnpm build");

const html = readFileSync(file, "utf8");

// Ресурсные позиции: внешние скрипты/стили/картинки, url() в CSS, @import.
// Строковые константы вида http://www.w3.org/2000/svg (XML-namespace внутри
// react-dom) ресурсом не являются — это идентификаторы, а не адреса загрузки.
const checks = [
  [/<script[^>]+src\s*=/i, "есть внешний <script src=…>"],
  [/<link[^>]+href\s*=/i, "есть внешний <link href=…>"],
  [/<img[^>]+src\s*=\s*["'](?!data:)/i, "есть <img src> не data-URL"],
  [/\b(?:src|href)\s*=\s*["'`]https?:\/\//i, "атрибут src/href с абсолютным URL"],
  [/url\(\s*["']?https?:\/\//i, "CSS url() с абсолютным URL"],
  [/@import\s+url\(/i, "CSS @import"],
  [/\bimport\s*\(\s*["']https?:\/\//i, "динамический import() внешнего URL"],
  [/<iframe\b/i, "есть <iframe>"],
];
for (const [re, message] of checks) {
  const m = html.match(re);
  if (m) fail(message + ": " + m[0]);
}
if (!html.includes("Подбор радиального вентилятора")) fail("нет заголовка приложения");
// Ленивый захват: жадный квантификатор на ~250 КБ упирается в лимит отката V8.
const module = /<script type="module"[^>]*>([\s\S]*?)<\/script>/.exec(html);
if (!module || module[1].length < 1000) fail("нет инлайн-модуля приложения");
const bytes = statSync(file).size;
if (bytes > MAX_BYTES) fail(`размер ${bytes} байт превышает ${MAX_BYTES}`);

// Для отчёта: какие строки-URL остались (ожидаемо — только w3.org namespaces)
const urls = [...new Set(html.match(/https?:\/\/[^\s"'`<>)]+/g) ?? [])];
console.log(`check-single-file: OK — ${file} (${(bytes / 1024).toFixed(0)} КБ), внешних ресурсов нет`);
if (urls.length) console.log("  строковые константы-URL (не ресурсы): " + urls.join(", "));

function exists(p) {
  try { statSync(p); return true; } catch { return false; }
}
function fail(message) {
  console.error("check-single-file: " + message);
  process.exit(1);
}
