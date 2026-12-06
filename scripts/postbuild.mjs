// После `vite build`: единственный dist/index.html → ./fan-selector.html в корне.
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const from = path.join(root, "dist", "index.html");
const to = path.join(root, "fan-selector.html");

if (!existsSync(from)) {
  console.error("postbuild: не найден dist/index.html — сначала выполните vite build");
  process.exit(1);
}
if (existsSync(to)) rmSync(to);
mkdirSync(path.dirname(to), { recursive: true });
renameSync(from, to);
rmSync(path.join(root, "dist"), { recursive: true, force: true });
console.log("postbuild: " + path.relative(root, to));
