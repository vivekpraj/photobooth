"""Shared pytest fixtures for DualBooth Python E2E opaque-box tests.

All imports of FastAPI, httpx, websockets, and backend application modules are
kept strictly inside fixture/helper bodies so ``pytest --collect-only`` remains
clean regardless of partial milestone build state.
"""

from __future__ import annotations

import contextlib
import importlib
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Callable, Iterator

import pytest

E2E_PYTHON_DIR = Path(__file__).resolve().parent
if str(E2E_PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(E2E_PYTHON_DIR))


def _ensure_backend_syspaths(project_root: Path) -> None:
    """Insert both project root and backend/ into sys.path once."""
    backend_path = str(project_root / "backend")
    root_path = str(project_root)
    for path_entry in (backend_path, root_path):
        if path_entry not in sys.path:
            sys.path.insert(0, path_entry)


def _resolve_asgi_target(project_root: Path) -> str:
    """Inspect backend/app/main.py to select ``app.main:app`` or ``backend.app.main:app``.

    Selecting the same module namespace that ``main.py`` uses prevents
    ``ModuleNotFoundError`` and avoids loading duplicate module singletons.
    """
    main_py = project_root / "backend" / "app" / "main.py"
    if not main_py.is_file():
        raise AssertionError(f"Expected FastAPI entrypoint missing: {main_py}")
    source = main_py.read_text(encoding="utf-8", errors="replace")
    if re.search(r"^\s*(?:from|import)\s+app(?:\.|\b)", source, re.MULTILINE):
        return "app.main:app"
    return "backend.app.main:app"


def _load_fastapi_app(project_root: Path):
    """Lazy-load the FastAPI ASGI application object."""
    _ensure_backend_syspaths(project_root)
    target = _resolve_asgi_target(project_root)
    module_path, attr_name = target.split(":", 1)
    module = importlib.import_module(module_path)
    app = getattr(module, attr_name, None)
    if app is None:
        raise AssertionError(f"ASGI attribute '{attr_name}' not found in '{module_path}'")
    return app


def _find_free_port() -> int:
    """Allocate an ephemeral free TCP port bound to 127.0.0.1."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _terminate_process(proc: subprocess.Popen) -> None:
    """Terminate a spawned uvicorn subprocess cleanly."""
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5.0)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5.0)


def _poll_health(
    base_url: str,
    proc: subprocess.Popen,
    log_path: Path,
    timeout: float = 15.0,
) -> None:
    """Poll GET /health until HTTP 200 or fail with captured server output."""
    import httpx

    deadline = time.monotonic() + timeout
    last_err: str = "no response yet"
    with httpx.Client(timeout=1.0) as client:
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                logs = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else ""
                raise RuntimeError(
                    f"uvicorn exited prematurely with code {proc.returncode}.\n--- Server Logs ---\n{logs}"
                )
            try:
                resp = client.get(f"{base_url}/health")
                if resp.status_code == 200:
                    return
                last_err = f"HTTP {resp.status_code}: {resp.text}"
            except Exception as exc:
                last_err = str(exc)
            time.sleep(0.15)

    _terminate_process(proc)
    logs = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else ""
    raise RuntimeError(
        f"Timed out waiting {timeout}s for {base_url}/health ({last_err}).\n--- Server Logs ---\n{logs}"
    )


def _select_python_executable(project_root: Path) -> str:
    """Prefer project .venv Python if present, else current interpreter."""
    win_venv = project_root / ".venv" / "Scripts" / "python.exe"
    if win_venv.is_file():
        return str(win_venv)
    posix_venv = project_root / ".venv" / "bin" / "python"
    if posix_venv.is_file():
        return str(posix_venv)
    return sys.executable


def _spawn_uvicorn(
    project_root: Path,
    log_path: Path,
    env_overrides: dict[str, str] | None = None,
) -> tuple[str, subprocess.Popen, object]:
    """Start uvicorn on an ephemeral 127.0.0.1 port with captured logs."""
    target = _resolve_asgi_target(project_root)
    port = _find_free_port()
    base_url = f"http://127.0.0.1:{port}"

    env = os.environ.copy()
    existing_pp = env.get("PYTHONPATH", "")
    pp_parts = [str(project_root / "backend"), str(project_root)]
    if existing_pp:
        pp_parts.append(existing_pp)
    env["PYTHONPATH"] = os.pathsep.join(pp_parts)
    env["PYTHONUNBUFFERED"] = "1"
    if env_overrides:
        env.update(env_overrides)

    py_exe = _select_python_executable(project_root)
    cmd = [
        py_exe,
        "-m",
        "uvicorn",
        target,
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--log-level",
        "info",
    ]
    log_file = log_path.open("w", encoding="utf-8", errors="replace")
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(project_root),
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            text=True,
        )
        _poll_health(base_url, proc, log_path, timeout=15.0)
    except Exception:
        log_file.close()
        raise
    return base_url, proc, log_file


@pytest.fixture(scope="session")
def project_root() -> Path:
    """Return repository root ``d:\\Photobooth``."""
    return Path(__file__).resolve().parents[3]


@pytest.fixture(scope="session")
def backend_dir(project_root: Path) -> Path:
    """Return ``d:\\Photobooth\\backend``."""
    return project_root / "backend"


@pytest.fixture(scope="session")
def frontend_dir(project_root: Path) -> Path:
    """Return ``d:\\Photobooth\\frontend``."""
    return project_root / "frontend"


@pytest.fixture(scope="session")
def venv_python(project_root: Path) -> Path:
    """Return path to ``d:\\Photobooth\\.venv\\Scripts\\python.exe`` (or POSIX fallback)."""
    win_py = project_root / ".venv" / "Scripts" / "python.exe"
    if win_py.exists():
        return win_py
    posix_py = project_root / ".venv" / "bin" / "python"
    if posix_py.exists():
        return posix_py
    return win_py


@pytest.fixture(scope="function")
def asgi_client(project_root: Path) -> Iterator[object]:
    """In-process FastAPI TestClient with full ASGI lifespan management."""
    from fastapi.testclient import TestClient

    app = _load_fastapi_app(project_root)
    with TestClient(app) as client:
        yield client


@pytest.fixture(scope="session")
def live_backend_url(project_root: Path, tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    """Provide a live HTTP backend URL (honoring DUALBOOTH_E2E_BACKEND_URL or spawning uvicorn)."""
    override = os.environ.get("DUALBOOTH_E2E_BACKEND_URL", "").strip()
    if override:
        yield override.rstrip("/")
        return

    log_dir = tmp_path_factory.mktemp("dualbooth_live_backend")
    log_path = log_dir / "uvicorn_live.log"
    base_url, proc, log_file = _spawn_uvicorn(project_root, log_path)
    try:
        yield base_url
    finally:
        _terminate_process(proc)
        log_file.close()


@pytest.fixture(scope="function")
def isolated_backend_factory(
    project_root: Path,
    tmp_path_factory: pytest.TempPathFactory,
) -> Callable[..., contextlib.AbstractContextManager]:
    """Factory returning a context manager for an isolated uvicorn process with custom env."""

    @contextlib.contextmanager
    def _start(
        env_overrides: dict[str, str] | None = None,
        *,
        log_name: str = "uvicorn_isolated.log",
    ):
        log_dir = tmp_path_factory.mktemp("dualbooth_isolated_backend")
        log_path = log_dir / log_name
        base_url, proc, log_file = _spawn_uvicorn(project_root, log_path, env_overrides=env_overrides)
        try:
            def _read_logs() -> str:
                log_file.flush()
                return log_path.read_text(encoding="utf-8", errors="replace")

            yield SimpleNamespace(
                base_url=base_url,
                log_path=log_path,
                read_logs=_read_logs,
                process=proc,
            )
        finally:
            _terminate_process(proc)
            log_file.close()

    return _start


@pytest.fixture(scope="session")
def ws_url_for() -> Callable[[str, str, str, str | None], str]:
    """Return a helper function converting an HTTP base URL into a WS room URL."""
    from helpers.backend_client import build_ws_url

    return build_ws_url
