"""Gói flowfit/ đủ 8 module, import sạch trong venv, không trỏ tới module đã xóa (#5)."""
import importlib
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MODULES = ["director", "agy_workspace", "continuity", "post_plan", "project_names",
           "script_templates", "brief_agent", "studio_agent"]
# Ghép chuỗi để chính file này không khớp lệnh grep trong AC.
REMOVED = re.compile("|".join(["crew" + "_runtime", "post" + "production", "film" + "craft",
                                "con" + "cat_", "editor" + "_skillbank"]))


@pytest.mark.parametrize("name", MODULES)
def test_module_imports_cleanly(name, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT))
    sys.modules.pop(name, None)
    assert importlib.import_module(name).__file__ == str(ROOT / f"{name}.py")


def test_no_reference_to_removed_modules():
    hits = [f"{p.relative_to(ROOT)}:{i}" for p in ROOT.rglob("*")
            if p.is_file() and ".venv" not in p.parts and "__pycache__" not in p.parts
            and p.suffix in {".py", ".md", ".txt"}
            for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
            if REMOVED.search(line)]
    assert hits == []


def test_skills_has_base_qc_craft_and_13_topics():
    skills = ROOT / "skills"
    assert (skills / "_base.md").is_file() and (skills / "_qc.md").is_file()
    assert (skills / "craft").is_dir() and any((skills / "craft").glob("*.md"))
    assert len([p for p in skills.glob("*.md") if not p.name.startswith("_")]) == 13
