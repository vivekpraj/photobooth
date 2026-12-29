"""Tier 1 Happy-Path E2E Tests for Feature F1: Environment & Backend Scaffold."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest


@pytest.mark.tier1
def test_f01_required_root_and_backend_files_exist(project_root: Path) -> None:
    """T1-F1-01: PRD §5.4 + PROJECT.md required root & backend skeleton files exist."""
    required_paths = [
        ".gitignore",
        ".env.example",
        "README.md",
        "backend/requirements.txt",
        "backend/app/__init__.py",
        "backend/app/main.py",
        "backend/app/models/__init__.py",
        "backend/app/models/room.py",
        "backend/app/routes/__init__.py",
        "backend/app/routes/rooms.py",
        "backend/app/services/__init__.py",
        "backend/app/services/room_manager.py",
        "backend/app/services/session_manager.py",
        "backend/app/websocket/__init__.py",
        "backend/app/websocket/signaling.py",
        "backend/tests/__init__.py",
        "backend/tests/test_rooms_api.py",
        "backend/tests/test_websocket_signaling.py",
    ]
    missing = [rel for rel in required_paths if not (project_root / rel).is_file()]
    assert not missing, f"Missing required root/backend files: {missing}"

    non_init_required = [rel for rel in required_paths if not rel.endswith("__init__.py")]
    empty = [rel for rel in non_init_required if (project_root / rel).stat().st_size == 0]
    assert not empty, f"Expected non-empty required files, found empty: {empty}"


@pytest.mark.tier1
def test_f01_requirements_txt_exact_six_packages(backend_dir: Path) -> None:
    """T1-F1-02: backend/requirements.txt contains strictly the 6 allowed packages."""
    req_file = backend_dir / "requirements.txt"
    assert req_file.is_file(), f"Missing {req_file}"

    raw_lines = [
        line.strip()
        for line in req_file.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    assert len(raw_lines) == 6, f"Expected 6 package entries, got {len(raw_lines)}: {raw_lines}"

    expected_packages = {"fastapi", "uvicorn", "websockets", "pydantic", "pytest", "httpx"}
    parsed_names: set[str] = set()
    for line in raw_lines:
        match = re.match(r"^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*([><=!~]=?.*)?$", line)
        assert match is not None, f"Unparseable requirement line: {line!r}"
        pkg_name = match.group(1).lower()
        parsed_names.add(pkg_name)
        if pkg_name == "uvicorn":
            assert "[standard]" in line.lower(), f"uvicorn must include [standard] extra: {line!r}"

    assert parsed_names == expected_packages, (
        f"requirements.txt mismatch: expected {sorted(expected_packages)}, got {sorted(parsed_names)}"
    )


@pytest.mark.tier1
def test_f01_venv_python_312_and_six_packages_importable(venv_python: Path) -> None:
    """T1-F1-03: d:\\Photobooth\\.venv is Python 3.12 and imports all 6 packages cleanly."""
    assert venv_python.is_file(), f"Missing virtualenv Python: {venv_python}"

    ver_proc = subprocess.run(
        [str(venv_python), "--version"],
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert ver_proc.returncode == 0, f"python --version failed: {ver_proc.stderr}"
    version_out = (ver_proc.stdout + ver_proc.stderr).strip()
    assert "Python 3.12" in version_out, f"Expected Python 3.12.x, got: {version_out!r}"

    import_script = (
        "import fastapi, uvicorn, websockets, pydantic, pytest, httpx; "
        "print('OK', fastapi.__version__, uvicorn.__version__, websockets.__version__, "
        "pydantic.__version__, pytest.__version__, httpx.__version__)"
    )
    imp_proc = subprocess.run(
        [str(venv_python), "-c", import_script],
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert imp_proc.returncode == 0, f"Package import check failed: {imp_proc.stderr}\n{imp_proc.stdout}"
    assert "OK" in imp_proc.stdout


@pytest.mark.tier1
def test_f01_fastapi_app_health_endpoint(asgi_client) -> None:
    """T1-F1-04: FastAPI app boots and responds 200 {'status': 'ok'} on GET /health."""
    resp = asgi_client.get("/health")
    assert resp.status_code == 200, f"GET /health returned {resp.status_code}: {resp.text}"
    assert resp.json() == {"status": "ok"}


@pytest.mark.tier1
def test_f01_cors_allows_configured_frontend_origin(asgi_client) -> None:
    """T1-F1-05: CORS middleware permits configured localhost:3000 frontend origin."""
    resp = asgi_client.get("/health", headers={"Origin": "http://localhost:3000"})
    assert resp.status_code == 200
    allow_origin = resp.headers.get("access-control-allow-origin")
    assert allow_origin in {"http://localhost:3000", "*"}, (
        f"Expected CORS allow-origin for http://localhost:3000, got: {allow_origin!r}"
    )

    preflight = asgi_client.options(
        "/rooms",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code in {200, 204}, (
        f"CORS preflight OPTIONS /rooms failed: {preflight.status_code} {preflight.text}"
    )
    assert preflight.headers.get("access-control-allow-origin") in {"http://localhost:3000", "*"}


@pytest.mark.tier1
def test_f01_backend_unit_tests_pass(project_root: Path, venv_python: Path) -> None:
    """T1-F1-06: Backend unit tests under backend/tests execute and pass with .venv pytest."""
    assert venv_python.is_file(), f"Missing virtualenv Python: {venv_python}"
    tests_dir = project_root / "backend" / "tests"
    assert tests_dir.is_dir(), f"Missing backend tests directory: {tests_dir}"

    proc = subprocess.run(
        [str(venv_python), "-m", "pytest", str(tests_dir), "-v"],
        cwd=str(project_root),
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, (
        f"backend/tests failed (exit {proc.returncode}):\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
