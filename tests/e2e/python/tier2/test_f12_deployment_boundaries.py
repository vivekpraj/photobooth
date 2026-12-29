"""Tier 2 Boundary & Negative E2E Tests for Feature F12: Production Deployment & Docs."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import pytest

from helpers.backend_client import connect_ws, get_health, parse_env_example, recv_json


@pytest.mark.tier2
def test_f12_env_example_contains_no_real_secrets(project_root: Path) -> None:
    """T2-F12-01: .env.example contains only empty or placeholder values for secret keys."""
    env_file = project_root / ".env.example"
    assert env_file.is_file(), f"Missing {env_file}"
    entries = parse_env_example(env_file)
    assert entries, ".env.example must define environment keys"

    sensitive_key_pattern = re.compile(r"(SECRET|KEY|PASSWORD|TOKEN|CREDENTIAL)", re.IGNORECASE)
    placeholder_pattern = re.compile(r"^(|<[^>]+>|change[-_]?me.*|your[-_].*|example.*|replace[-_].*)$", re.IGNORECASE)

    for key, val in entries.items():
        if sensitive_key_pattern.search(key):
            assert placeholder_pattern.match(val), (
                f"Sensitive key {key!r} in .env.example appears to have a non-placeholder value: {val!r}"
            )


@pytest.mark.tier2
def test_f12_deployment_configs_contain_no_hardcoded_secrets(
    project_root: Path,
    backend_dir: Path,
    frontend_dir: Path,
) -> None:
    """T2-F12-02: Deployment configs exist and contain zero hardcoded secrets or credentials."""
    config_files = [
        backend_dir / "Dockerfile",
        project_root / "render.yaml",
        frontend_dir / "vercel.json",
        frontend_dir / "next.config.ts",
    ]
    missing = [str(p) for p in config_files if not p.is_file()]
    assert not missing, f"Missing required deployment config files: {missing}"

    secret_patterns = [
        re.compile(r"AKIA[0-9A-Z]{16}"),
        re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
        re.compile(r"TURN_SECRET\s*[:=]\s*['\"]?[A-Za-z0-9+/=_-]{8,}", re.IGNORECASE),
        re.compile(r"TURN_CREDENTIAL\s*[:=]\s*['\"]?[A-Za-z0-9+/=_-]{8,}", re.IGNORECASE),
        re.compile(r"(?:API_KEY|AUTH_SECRET|JWT_SECRET)\s*[:=]\s*['\"]?[A-Za-z0-9+/=_-]{8,}", re.IGNORECASE),
    ]
    for cfg in config_files:
        text = cfg.read_text(encoding="utf-8", errors="replace")
        for pat in secret_patterns:
            match = pat.search(text)
            assert match is None, f"Potential hardcoded secret {match.group(0)!r} found in {cfg}"


@pytest.mark.tier2
def test_f12_dockerfile_uses_non_loopback_and_configurable_port(backend_dir: Path) -> None:
    """T2-F12-03: backend/Dockerfile CMD/ENTRYPOINT binds 0.0.0.0 (not 127.0.0.1) and honors PORT."""
    dockerfile = backend_dir / "Dockerfile"
    assert dockerfile.is_file(), f"Missing {dockerfile}"
    text = dockerfile.read_text(encoding="utf-8")

    cmd_lines = [
        ln.strip()
        for ln in text.splitlines()
        if re.match(r"^\s*(CMD|ENTRYPOINT)\b", ln, re.IGNORECASE)
    ]
    assert cmd_lines, "Dockerfile must declare CMD or ENTRYPOINT"
    joined_cmd = " ".join(cmd_lines)
    assert "0.0.0.0" in joined_cmd, f"Dockerfile CMD/ENTRYPOINT must bind 0.0.0.0: {cmd_lines}"
    assert "127.0.0.1" not in joined_cmd and "localhost" not in joined_cmd.lower(), (
        f"Dockerfile CMD/ENTRYPOINT must not bind loopback: {cmd_lines}"
    )
    assert "PORT" in joined_cmd, f"Dockerfile CMD/ENTRYPOINT must use PORT env var: {cmd_lines}"


@pytest.mark.tier2
def test_f12_readme_excludes_phase2_claims(project_root: Path) -> None:
    """T2-F12-04: README.md does not advertise Phase 2 differentiators as shipped Phase 1 features."""
    readme = project_root / "README.md"
    assert readme.is_file(), f"Missing {readme}"
    text = readme.read_text(encoding="utf-8")
    lower = text.lower()

    phase2_terms = ("bojeong", "ffmpeg.wasm", "reveal cam", "director mode", "split-mail", "blind-reveal")
    for term in phase2_terms:
        if term in lower:
            idx = lower.index(term)
            window = lower[max(0, idx - 60) : min(len(lower), idx + 60)]
            assert any(kw in window for kw in ("phase 2", "post-mvp", "not ", "no ", "exclude", "future")), (
                f"README.md mentions Phase 2 term {term!r} without marking it excluded/Phase 2: {window!r}"
            )


@pytest.mark.tier2
@pytest.mark.live
def test_f12_live_backend_rejects_unconfigured_or_invalid_ws_cleanly(live_backend_url: str) -> None:
    """T2-F12-05: Live server rejects invalid WS rooms/params cleanly and stays healthy afterwards."""
    import websockets.exceptions

    async def _probe_ws(room_id: str, role: str, sid: str | None) -> None:
        rejected = False
        try:
            async with connect_ws(live_backend_url, room_id, role, sid) as ws:
                msg = await recv_json(ws, timeout=3.0)
                assert msg.get("type") == "error"
                rejected = True
        except (websockets.exceptions.InvalidStatus, websockets.exceptions.ConnectionClosed):
            rejected = True
        assert rejected, f"Expected WS rejection for room={room_id!r}, role={role!r}"

    asyncio.run(_probe_ws("UNKNOWN99", "host", "bad-sid"))
    asyncio.run(_probe_ws("UNKNOWN99", "spectator", None))

    status_code, body = get_health(live_backend_url)
    assert status_code == 200 and body == {"status": "ok"}


@pytest.mark.tier2
def test_f12_render_and_vercel_configs_enforce_secure_origins_and_paths(
    project_root: Path,
    frontend_dir: Path,
) -> None:
    """T2-F12-06: render.yaml, vercel.json, and .env.example align with HTTPS/wss:// and /health."""
    try:
        import yaml
    except ImportError as exc:
        raise AssertionError("PyYAML is required to validate render.yaml") from exc

    render_file = project_root / "render.yaml"
    assert render_file.is_file(), f"Missing {render_file}"
    render_data = yaml.safe_load(render_file.read_text(encoding="utf-8"))
    assert isinstance(render_data, dict)
    assert "/health" in json.dumps(render_data)

    vercel_file = frontend_dir / "vercel.json"
    assert vercel_file.is_file(), f"Missing {vercel_file}"
    vercel_data = json.loads(vercel_file.read_text(encoding="utf-8"))
    assert isinstance(vercel_data, dict)

    env_text = (project_root / ".env.example").read_text(encoding="utf-8").lower()
    assert "https://" in env_text and "wss://" in env_text, (
        ".env.example must document https:// and wss:// production URLs per PRD §6.1"
    )
