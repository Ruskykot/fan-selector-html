"""Генератор фиксации ЧРП-расчётов data/golden_vfd.json.

FS-ядро здесь — порт на TypeScript; эталон чисел берётся из Python-ядра
исходного проекта fan-selector (репозиторий radial-fan-selector-DSH).
Путь к пакету fan_selector задаётся переменной FAN_SELECTOR_CORE, по умолчанию
../fan-selector/fan-selector-plugin/core/select-radial-fan рядом с этим репозиторием.

Запуск (нужен Python 3.11+ с numpy):
    python scripts/gen_golden_vfd.py
Перегенерировать фикстуру следует ТОЛЬКО осознанно — после изменения данных
(и копии данных, и исходного ядра).
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CORE = ROOT.parent / "fan-selector" / "fan-selector-plugin" / "core" / "select-radial-fan"
CORE = Path(os.environ.get("FAN_SELECTOR_CORE", DEFAULT_CORE))
if not (CORE / "fan_selector" / "select.py").exists():
    sys.exit(f"Python-ядро не найдено: {CORE} — задайте FAN_SELECTOR_CORE")
sys.path.insert(0, str(CORE))

from fan_selector.select import run_selection  # noqa: E402

POINTS = [
    {"q_req": 7500.0, "p_req": 700.0, "pressure_type": "FULL",
     "regulation_mode": "VFD", "freq_min_hz": 20.0, "freq_max_hz": 60.0},
    {"q_req": 12000.0, "p_req": 850.0, "pressure_type": "FULL",
     "regulation_mode": "VFD", "freq_min_hz": 30.0, "freq_max_hz": 50.0},
    {"q_req": 5000.0, "p_req": 800.0, "pressure_type": "STATIC",
     "regulation_mode": "VFD", "freq_min_hz": 20.0, "freq_max_hz": 60.0},
    {"q_req": 300.0, "p_req": 80.0, "pressure_type": "FULL",
     "regulation_mode": "VFD", "freq_min_hz": 20.0, "freq_max_hz": 60.0},
    {"q_req": 7500.0, "p_req": 700.0, "pressure_type": "FULL",
     "regulation_mode": "VFD", "freq_min_hz": 40.0, "freq_max_hz": 50.0},
]


def _passed_entry(r):
    return {
        "model": r["model"],
        "d_reg_pa": r["d_reg_pa"],
        "eta_req": r["eta_req"],
        "n_shaft_with_margin_w": r["n_shaft_with_margin_w"],
        "motor": r["motor"],
        "f_hz": r["f_hz"],
        "n_rpm": r["n_rpm"],
        "n_in_w": r["n_in_w"],
        "vfd": r["vfd"],
    }


def main():
    import warnings
    points = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for query in POINTS:
            res = run_selection(query)
            if "error" in res:
                points.append({"query": query, "error": res["error"]})
                continue
            points.append({
                "query": query,
                "summary": res["summary"],
                "passed": [_passed_entry(r) for r in res["results"] if r["passed"]],
            })
    out = {"version": 1, "points": points}
    target = ROOT / "data" / "golden_vfd.json"
    target.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("wrote %s (%d points)" % (target, len(points)))


if __name__ == "__main__":
    main()
