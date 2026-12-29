from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx
import websockets

ROOT = Path(__file__).resolve().parent.parent
PYTHON_EXE = str(ROOT / ".venv" / "Scripts" / "python.exe")
NPM_CMD = "npm.cmd" if os.name == "nt" else "npm"


def run_cmd(cmd: list[str], cwd: Path = ROOT) -> tuple[bool, str]:
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    output = (proc.stdout or "") + "\n" + (proc.stderr or "")
    return proc.returncode == 0, output.strip()


async def recv_type(ws, event_type: str) -> dict:
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("type") == event_type:
            return msg


async def run_live_smoke() -> tuple[bool, str]:
    proc = subprocess.Popen(
        [
            PYTHON_EXE,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8011",
        ],
        cwd=str(ROOT / "backend"),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        await asyncio.sleep(2.0)
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8011") as client:
            h = await client.get("/health")
            assert h.status_code == 200 and h.json()["status"] == "ok"
            r = (await client.post("/rooms")).json()
            rid, host_sid = r["room_id"], r["session_id"]
            g = (await client.post(f"/rooms/{rid}/join")).json()
            guest_sid = g["session_id"]
            full = await client.post(f"/rooms/{rid}/join")
            assert full.status_code == 409

        async with (
            websockets.connect(
                f"ws://127.0.0.1:8011/ws/{rid}?role=host&session_id={host_sid}"
            ) as wh,
            websockets.connect(
                f"ws://127.0.0.1:8011/ws/{rid}?role=guest&session_id={guest_sid}"
            ) as wg,
        ):
            await wh.send(
                json.dumps({"type": "clock_sync_ping", "client_sent_at": 12345})
            )
            pong = await recv_type(wh, "clock_sync_pong")
            assert pong["client_sent_at"] == 12345

            await wh.send(json.dumps({"type": "participant_ready"}))
            await wg.send(json.dumps({"type": "participant_ready"}))
            await recv_type(wh, "participant_ready")
            await recv_type(wg, "participant_ready")

            await wh.send(
                json.dumps(
                    {"type": "design_updated", "design": {"website_theme": "retro"}}
                )
            )
            d1 = await recv_type(wh, "design_updated")
            d2 = await recv_type(wg, "design_updated")
            assert (
                d1["design"]["website_theme"] == "retro"
                and d2["design"]["website_theme"] == "retro"
            )

            await wh.send(
                json.dumps({"type": "capture_request", "capture_number": 1})
            )
            c1 = await recv_type(wh, "capture_scheduled")
            c2 = await recv_type(wg, "capture_scheduled")
            assert c1["capture_number"] == 1 and c2["capture_number"] == 1
        return True, "HTTP + WebSocket live smoke check passed"
    except Exception as exc:
        return False, f"Smoke check failed: {exc}"
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


def check_required_files() -> tuple[bool, str]:
    required = [
        ".venv/Scripts/python.exe",
        ".gitignore",
        ".env.example",
        "README.md",
        "PROJECT_LOG.md",
        "PROJECT_DOCS.md",
        "FEATURE_SCORECARD.md",
        "render.yaml",
        "backend/Dockerfile",
        "backend/requirements.txt",
        "frontend/vercel.json",
        "frontend/package.json",
        "frontend/lib/boothModes.ts",
        "frontend/lib/designConfig.ts",
        "frontend/lib/imageComposer.ts",
    ]
    missing = [rel for rel in required if not (ROOT / rel).exists()]
    if missing:
        return False, f"Missing: {', '.join(missing)}"
    return True, f"All {len(required)} required project & deployment files present"


def main() -> int:
    checks: list[tuple[str, bool, str]] = []

    ok_rest, _ = run_cmd(
        [PYTHON_EXE, "-m", "pytest", "backend/tests/test_rooms_api.py", "-q"]
    )
    checks.append(
        ("1. Backend REST & Room Cap (14 tests)", ok_rest, "pytest test_rooms_api.py")
    )

    ok_ws, _ = run_cmd(
        [PYTHON_EXE, "-m", "pytest", "backend/tests/test_websocket_signaling.py", "-q"]
    )
    checks.append(
        (
            "2. Backend WS Signaling & Zero-Storage (21 tests)",
            ok_ws,
            "pytest test_websocket_signaling.py",
        )
    )

    ok_vitest, _ = run_cmd([NPM_CMD, "--prefix", "frontend", "run", "test"])
    checks.append(
        (
            "3. Frontend Core Libs, 64 Combos & Viral Modes",
            ok_vitest,
            "vitest run (coreLibs.test.ts)",
        )
    )

    ok_build, _ = run_cmd([NPM_CMD, "--prefix", "frontend", "run", "build"])
    checks.append(
        ("4. Frontend TypeScript & Next.js Build", ok_build, "next build")
    )

    ok_smoke, smoke_msg = asyncio.run(run_live_smoke())
    checks.append(("5. Live Server HTTP + WS Smoke Check", ok_smoke, smoke_msg))

    ok_files, files_msg = check_required_files()
    checks.append(("6. Project Structure & Deployment Configs", ok_files, files_msg))

    passed = sum(1 for _, ok, _ in checks if ok)
    total = len(checks)
    pct = round((passed / total) * 100)

    print("\n=== DUALBOOTH FEATURE SCORECARD ===")
    for name, ok, detail in checks:
        status = "PASS" if ok else "FAIL"
        print(f"[{status}] {name} — {detail}")
    print(f"\nSCORE: {passed}/{total} ({pct}%)\n")

    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
