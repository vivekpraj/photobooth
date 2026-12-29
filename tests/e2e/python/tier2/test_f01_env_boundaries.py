"""Tier 2 Boundary & Negative E2E Tests for Feature F1: Environment & Backend Scaffold."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import pytest

BANNED_PACKAGES = {
    "pytest-asyncio",
    "playwright",
    "sqlalchemy",
    "alembic",
    "redis",
    "psycopg2",
    "psycopg2-binary",
    "pymongo",
    "pillow",
    "opencv-python",
    "mediapipe",
    "celery",
    "boto3",
    "python-socketio",
    "flask",
    "django",
}


@pytest.mark.tier2
def test_f01_venv_has_no_extra_or_banned_packages(venv_python: Path) -> None:
    """T2-F1-01: .venv contains strictly the transitive closure of the 6 allowed packages (+ pip/setuptools/wheel)."""
    assert venv_python.is_file(), f"Missing virtualenv Python: {venv_python}"

    script = (
        "import importlib.metadata as md, json, re\n"
        "from packaging.requirements import Requirement\n"
        "def norm(n): return re.sub(r'[-_.]+', '-', n).lower()\n"
        "installed = {norm(d.metadata['Name']) for d in md.distributions()}\n"
        "roots = {'fastapi', 'uvicorn', 'websockets', 'pydantic', 'pytest', 'httpx', 'pip', 'setuptools', 'wheel'}\n"
        "allowed = set()\n"
        "stack = [(r, 'standard' if r == 'uvicorn' else '') for r in roots if r in installed]\n"
        "seen = set()\n"
        "while stack:\n"
        "    pkg, extra = stack.pop()\n"
        "    if (pkg, extra) in seen:\n"
        "        continue\n"
        "    seen.add((pkg, extra))\n"
        "    allowed.add(pkg)\n"
        "    for raw in (md.requires(pkg) or []):\n"
        "        req = Requirement(raw)\n"
        "        if req.marker is None or req.marker.evaluate({'extra': extra}):\n"
        "            dep = norm(req.name)\n"
        "            if dep in installed:\n"
        "                for e in (list(req.extras) or ['']):\n"
        "                    stack.append((dep, e))\n"
        "print(json.dumps({'installed': sorted(installed), 'extra': sorted(installed - allowed)}))\n"
    )
    proc = subprocess.run(
        [str(venv_python), "-c", script],
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert proc.returncode == 0, f"Failed inspecting .venv metadata: {proc.stderr}"
    info = json.loads(proc.stdout)
    installed = set(info["installed"])
    extra = info["extra"]

    banned_present = sorted(installed & BANNED_PACKAGES)
    assert not banned_present, f"Banned packages installed in .venv: {banned_present}"
    assert not extra, f"Unapproved top-level/extra packages installed in .venv: {extra}"


@pytest.mark.tier2
def test_f01_requirements_txt_has_no_banned_or_duplicate_packages(backend_dir: Path) -> None:
    """T2-F1-02: backend/requirements.txt has zero duplicate lines or banned packages."""
    req_file = backend_dir / "requirements.txt"
    assert req_file.is_file(), f"Missing {req_file}"

    lines = [
        line.strip()
        for line in req_file.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    names: list[str] = []
    for line in lines:
        match = re.match(r"^([A-Za-z0-9_.-]+)", line)
        assert match is not None, f"Invalid requirement syntax: {line!r}"
        names.append(re.sub(r"[-_.]+", "-", match.group(1)).lower())

    assert len(names) == len(set(names)), f"Duplicate entries in requirements.txt: {names}"
    assert len(names) == 6, f"Expected strictly 6 unique entries in requirements.txt, got {names}"
    banned_found = sorted(set(names) & BANNED_PACKAGES)
    assert not banned_found, f"Banned packages found in requirements.txt: {banned_found}"


@pytest.mark.tier2
def test_f01_gitignore_excludes_sensitive_and_build_artifacts(project_root: Path) -> None:
    """T2-F1-03: .gitignore excludes .env secrets, .venv, __pycache__, node_modules, and .next."""
    gitignore = project_root / ".gitignore"
    assert gitignore.is_file(), f"Missing {gitignore}"
    text = gitignore.read_text(encoding="utf-8")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip() and not ln.strip().startswith("#")]

    assert any(ln in {".env", ".env*"} for ln in lines), ".gitignore must ignore .env"
    assert any(".env" in ln and "local" in ln for ln in lines), ".gitignore must ignore .env*.local"
    assert any(ln in {".venv", ".venv/"} for ln in lines), ".gitignore must ignore .venv"
    assert any("__pycache__" in ln for ln in lines), ".gitignore must ignore __pycache__"
    assert any("node_modules" in ln for ln in lines), ".gitignore must ignore node_modules"
    assert any(".next" in ln for ln in lines), ".gitignore must ignore .next"


@pytest.mark.tier2
def test_f01_no_teamwork_metadata_in_project_root(project_root: Path) -> None:
    """T2-F1-04: No .agents or .agents/teamwork metadata directory exists inside d:\\Photobooth."""
    skip_dirs = {".venv", "node_modules", ".git"}
    violations: list[str] = []
    for path in project_root.rglob("*"):
        if any(part in skip_dirs for part in path.parts):
            continue
        if path.name in {".agents", "AGENTS.md", "GEMINI.md"} or "teamwork" in path.parts:
            violations.append(str(path))
    assert not violations, f"Forbidden teamwork metadata inside project root: {violations}"


@pytest.mark.tier2
def test_f01_phase2_routes_and_features_excluded(asgi_client) -> None:
    """T2-F1-05: OpenAPI schema exposes zero Phase 2 routes (auth, payments, squads, bojeong, reveal, director)."""
    resp = asgi_client.get("/openapi.json")
    assert resp.status_code == 200, f"GET /openapi.json failed: {resp.status_code}"
    paths = list(resp.json().get("paths", {}).keys())
    assert paths, "Expected OpenAPI paths to be populated"

    banned_segments = (
        "/auth",
        "/login",
        "/users",
        "/register",
        "/payments",
        "/stripe",
        "/squads",
        "/bojeong",
        "/reveal",
        "/director",
        "/split-mail",
        "/prints",
    )
    phase2_paths = [p for p in paths if any(seg in p.lower() for seg in banned_segments)]
    assert not phase2_paths, f"Phase 2 endpoints found in Phase 1 OpenAPI schema: {phase2_paths}"


@pytest.mark.tier2
def test_f01_no_database_models_or_orm_files(backend_dir: Path) -> None:
    """T2-F1-06: backend/ contains zero database files (.db/.sqlite) or ORM/DB engine imports."""
    assert backend_dir.is_dir(), f"Missing {backend_dir}"
    db_files = [
        str(p)
        for p in backend_dir.rglob("*")
        if p.is_file() and p.suffix.lower() in {".db", ".sqlite", ".sqlite3"}
    ]
    assert not db_files, f"Database files forbidden in Phase 1 backend/: {db_files}"

    orm_patterns = re.compile(r"\b(sqlalchemy|alembic|sqlite3|psycopg2|pymongo|create_engine)\b", re.IGNORECASE)
    for py_file in (backend_dir / "app").rglob("*.py"):
        content = py_file.read_text(encoding="utf-8", errors="replace")
        match = orm_patterns.search(content)
        assert match is None, f"Forbidden DB/ORM symbol {match.group(0)!r} found in {py_file}"
