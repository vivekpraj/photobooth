"""Tier 1 Happy-Path E2E Tests for Feature F12: Production Deployment Configs, Docs & Live Smoke."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import pytest

from helpers.backend_client import (
    connect_ws,
    create_room,
    get_health,
    get_room,
    join_room,
    parse_env_example,
    recv_until,
    send_json,
)


@pytest.mark.tier1
def test_f12_backend_dockerfile_present_and_valid(backend_dir: Path) -> None:
    """T1-F12-01: backend/Dockerfile exists and configures Python 3.12 + uvicorn on $PORT."""
    dockerfile = backend_dir / "Dockerfile"
    assert dockerfile.is_file(), f"Missing {dockerfile}"
    text = dockerfile.read_text(encoding="utf-8")

    assert re.search(r"^\s*FROM\s+python:3\.12", text, re.MULTILINE | re.IGNORECASE), (
        "Dockerfile must use Python 3.12 base image"
    )
    assert "requirements.txt" in text, "Dockerfile must install backend/requirements.txt"
    assert "uvicorn" in text.lower(), "Dockerfile must launch uvicorn"
    assert "0.0.0.0" in text, "Dockerfile must bind 0.0.0.0"
    assert "PORT" in text, "Dockerfile must reference PORT environment variable"


@pytest.mark.tier1
def test_f12_render_yaml_present_and_valid(project_root: Path) -> None:
    """T1-F12-02: render.yaml exists, parses cleanly via yaml.safe_load, and configures backend."""
    try:
        import yaml
    except ImportError as exc:
        raise AssertionError("PyYAML must be installed (via uvicorn[standard]) to parse render.yaml") from exc

    render_file = project_root / "render.yaml"
    assert render_file.is_file(), f"Missing {render_file}"
    data = yaml.safe_load(render_file.read_text(encoding="utf-8"))
    assert isinstance(data, dict), f"render.yaml must parse to a YAML mapping, got: {type(data)}"

    services = data.get("services")
    assert isinstance(services, list) and len(services) >= 1, (
        f"render.yaml must declare at least one service under 'services', got: {data}"
    )

    serialized = json.dumps(data)
    assert "/health" in serialized, "render.yaml must configure /health healthCheckPath"
    assert "backend" in serialized.lower() or "uvicorn" in serialized.lower(), (
        "render.yaml must target the FastAPI backend"
    )


@pytest.mark.tier1
def test_f12_vercel_json_and_next_config_valid(frontend_dir: Path) -> None:
    """T1-F12-03: frontend/vercel.json is valid JSON and frontend/next.config.ts exports Next config."""
    vercel_file = frontend_dir / "vercel.json"
    assert vercel_file.is_file(), f"Missing {vercel_file}"
    vercel_data = json.loads(vercel_file.read_text(encoding="utf-8"))
    assert isinstance(vercel_data, dict), "vercel.json must parse to a JSON object"

    next_config = frontend_dir / "next.config.ts"
    assert next_config.is_file(), f"Missing {next_config}"
    next_text = next_config.read_text(encoding="utf-8")
    assert "export default" in next_text or "module.exports" in next_text, (
        "next.config.ts must export a Next.js config object"
    )


@pytest.mark.tier1
def test_f12_env_example_documents_https_wss_and_turn(project_root: Path) -> None:
    """T1-F12-04: .env.example documents API/WS URLs (HTTPS/wss:// aware), CORS, and TURN."""
    env_file = project_root / ".env.example"
    assert env_file.is_file(), f"Missing {env_file}"
    raw_text = env_file.read_text(encoding="utf-8")
    entries = parse_env_example(env_file)

    assert "CORS_ORIGINS" in entries
    assert "NEXT_PUBLIC_API_URL" in entries
    assert "NEXT_PUBLIC_WS_URL" in entries
    assert "TURN_URLS" in entries
    assert "TURN_SECRET" in entries
    assert "https://" in raw_text.lower(), ".env.example must document HTTPS production URL usage"
    assert "wss://" in raw_text.lower(), ".env.example must document wss:// production WebSocket usage"


@pytest.mark.tier1
def test_f12_readme_documents_setup_tests_and_deployment(project_root: Path) -> None:
    """T1-F12-05: README.md documents backend (:8000), frontend (:3000), tests, and Render/Vercel deployment."""
    readme_file = project_root / "README.md"
    assert readme_file.is_file(), f"Missing {readme_file}"
    text = readme_file.read_text(encoding="utf-8")
    lower = text.lower()

    for required_token in (
        "8000",
        "3000",
        ".venv",
        "uvicorn",
        "npm",
        ".env.example",
        "pytest",
        "vitest",
        "render",
        "vercel",
    ):
        assert required_token in lower, f"README.md missing expected setup/deployment guidance for {required_token!r}"


@pytest.mark.tier1
@pytest.mark.live
def test_f12_live_backend_smoke_rest_and_ws(live_backend_url: str) -> None:
    """T1-F12-06: Live uvicorn smoke flow covering health, REST rooms, clock sync, design sync, and capture."""
    h_code, h_body = get_health(live_backend_url)
    assert h_code == 200 and h_body == {"status": "ok"}

    c_code, created = create_room(live_backend_url)
    assert c_code == 201
    room_id = created["room_id"]
    host_sid = created["session_id"]

    g_code, fetched = get_room(live_backend_url, room_id)
    assert g_code == 200 and fetched["room_id"] == room_id

    j_code, joined = join_room(live_backend_url, room_id)
    assert j_code == 200
    guest_sid = joined["session_id"]

    async def _ws_smoke() -> None:
        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws:
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await send_json(host_ws, {"type": "participant_ready", "role": "host"})
                await send_json(guest_ws, {"type": "participant_ready", "role": "guest"})
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
                )

                await send_json(host_ws, {"type": "clock_sync_ping", "client_sent_at": 1000})
                pong, _ = await recv_until(host_ws, lambda m: m.get("type") == "clock_sync_pong")
                assert pong["client_sent_at"] == 1000
                assert isinstance(pong["server_time"], (int, float))

                updated_design = {
                    "website_theme": "minimal",
                    "photostrip_format": "contact_sheet",
                    "visual_styling": "rich_expressive",
                    "caption": "Live Smoke",
                }
                await send_json(
                    guest_ws,
                    {"type": "design_updated", "design": updated_design, "updated_by": "guest"},
                )
                d_evt, _ = await recv_until(host_ws, lambda m: m.get("type") == "design_updated")
                assert d_evt["design"] == updated_design

                await send_json(host_ws, {"type": "capture_request", "capture_number": 1})
                sched_h, _ = await recv_until(host_ws, lambda m: m.get("type") == "capture_scheduled")
                sched_g, _ = await recv_until(guest_ws, lambda m: m.get("type") == "capture_scheduled")
                assert sched_h["capture_number"] == 1
                assert sched_h["capture_at"] == sched_g["capture_at"]

    asyncio.run(_ws_smoke())
