"""Opaque-box REST & WebSocket client helpers for DualBooth E2E tests.

Strictly uses stdlib + ``httpx`` + ``websockets`` with zero imports from
``backend.*`` or ``app.*``.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import statistics
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlencode

WEBSITE_THEMES = ("darkroom", "retro", "y2k", "minimal")
PHOTOSTRIP_FORMATS = ("classic", "polaroid", "film_negative", "contact_sheet")
VISUAL_STYLINGS = (
    "subtle_elegant",
    "rich_expressive",
    "playful_animated",
    "analog_nostalgic",
)

DEFAULT_DESIGN: dict[str, Any] = {
    "website_theme": "darkroom",
    "photostrip_format": "classic",
    "visual_styling": "subtle_elegant",
    "caption": "",
}


def build_ws_url(
    base_url: str,
    room_id: str,
    role: str,
    session_id: str | None = None,
) -> str:
    """Convert an HTTP/HTTPS base URL to a WS/WSS URL for ``WS /ws/{room_id}``."""
    clean = base_url.rstrip("/")
    if clean.startswith("https://"):
        ws_base = "wss://" + clean[len("https://") :]
    elif clean.startswith("http://"):
        ws_base = "ws://" + clean[len("http://") :]
    else:
        ws_base = clean

    params: dict[str, str] = {"role": role}
    if session_id is not None:
        params["session_id"] = session_id
    return f"{ws_base}/ws/{room_id}?{urlencode(params)}"


def _safe_json(resp: Any) -> dict[str, Any]:
    """Parse response JSON or return a diagnostic fallback dict."""
    try:
        data = resp.json()
        if isinstance(data, dict):
            return data
        return {"_json": data}
    except Exception:
        return {"_raw_text": getattr(resp, "text", "")}


# ---------------------------------------------------------------------------
# Synchronous REST Helpers (httpx.Client)
# ---------------------------------------------------------------------------


def get_health(base_url: str) -> tuple[int, dict[str, Any]]:
    import httpx

    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        resp = client.get("/health")
        return resp.status_code, _safe_json(resp)


def get_ice_servers(base_url: str) -> tuple[int, dict[str, Any]]:
    import httpx

    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        resp = client.get("/ice-servers")
        return resp.status_code, _safe_json(resp)


def create_room(base_url: str, design: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    import httpx

    payload = {"design": design} if design is not None else {}
    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        resp = client.post("/rooms", json=payload)
        return resp.status_code, _safe_json(resp)


def get_room(base_url: str, room_id: str) -> tuple[int, dict[str, Any]]:
    import httpx

    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        resp = client.get(f"/rooms/{room_id}")
        return resp.status_code, _safe_json(resp)


def join_room(
    base_url: str,
    room_id: str,
    session_id: str | None = None,
) -> tuple[int, dict[str, Any]]:
    import httpx

    payload = {"session_id": session_id} if session_id is not None else {}
    with httpx.Client(base_url=base_url, timeout=10.0) as client:
        resp = client.post(f"/rooms/{room_id}/join", json=payload)
        return resp.status_code, _safe_json(resp)


def parse_env_example(env_path: Path) -> dict[str, str]:
    """Parse KEY=VALUE entries from .env.example while ignoring comments/blanks."""
    entries: dict[str, str] = {}
    if not env_path.is_file():
        return entries
    for raw_line in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        entries[key.strip()] = value.strip()
    return entries


# ---------------------------------------------------------------------------
# Async WebSocket Helpers (invoked via asyncio.run inside sync tests)
# ---------------------------------------------------------------------------


def connect_ws(
    base_url: str,
    room_id: str,
    role: str,
    session_id: str | None = None,
    open_timeout: float = 5.0,
):
    """Return a ``websockets.connect(...)`` async context manager."""
    import websockets

    url = build_ws_url(base_url, room_id, role, session_id)
    return websockets.connect(url, open_timeout=open_timeout, close_timeout=2.0)


async def send_json(ws: Any, payload: dict[str, Any]) -> None:
    await ws.send(json.dumps(payload))


async def recv_json(ws: Any, timeout: float = 5.0) -> dict[str, Any]:
    raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise AssertionError(f"Expected JSON object from WS, got: {data!r}")
    return data


async def recv_until(
    ws: Any,
    predicate: Callable[[dict[str, Any]], bool],
    timeout: float = 5.0,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Receive WS JSON events until ``predicate(msg)`` matches or timeout expires."""
    skipped: list[dict[str, Any]] = []
    deadline = time.monotonic() + timeout
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError(
                f"Timed out after {timeout}s waiting for matching WS message; skipped={skipped!r}"
            )
        try:
            msg = await recv_json(ws, timeout=remaining)
        except TimeoutError as exc:
            raise TimeoutError(
                f"Timed out after {timeout}s waiting for matching WS message; skipped={skipped!r}"
            ) from exc
        if predicate(msg):
            return msg, skipped
        skipped.append(msg)


async def drain_events(ws: Any, quiet_timeout: float = 0.25) -> list[dict[str, Any]]:
    """Drain any buffered/pending WS events until quiet_timeout elapses."""
    events: list[dict[str, Any]] = []
    while True:
        try:
            events.append(await recv_json(ws, timeout=quiet_timeout))
        except (TimeoutError, asyncio.TimeoutError):
            break
    return events


async def calibrate_clock(ws: Any, samples: int = 5, timeout: float = 5.0) -> dict[str, Any]:
    """Run ``clock_sync_ping`` / ``clock_sync_pong`` and compute median offset."""
    offsets: list[float] = []
    rtts: list[float] = []
    pongs: list[dict[str, Any]] = []
    for _ in range(samples):
        t0 = int(time.time() * 1000)
        await send_json(ws, {"type": "clock_sync_ping", "client_sent_at": t0})
        pong, _ = await recv_until(
            ws,
            lambda m, sent=t0: m.get("type") == "clock_sync_pong" and m.get("client_sent_at") == sent,
            timeout=timeout,
        )
        t1 = int(time.time() * 1000)
        rtt = max(0, t1 - t0)
        server_time = pong["server_time"]
        offset = server_time - (t0 + rtt / 2.0)
        rtts.append(float(rtt))
        offsets.append(float(offset))
        pongs.append(pong)
        await asyncio.sleep(0.01)

    return {
        "offsets": offsets,
        "median_offset_ms": statistics.median(offsets),
        "rtts": rtts,
        "pongs": pongs,
    }


@dataclass
class RoomPairSession:
    base_url: str
    room_id: str
    host_session_id: str
    guest_session_id: str
    host_ws: Any
    guest_ws: Any
    create_data: dict[str, Any]
    join_data: dict[str, Any]
    initial_events: dict[str, list[dict[str, Any]]]


@contextlib.asynccontextmanager
async def setup_ready_pair(
    base_url: str,
    design: dict[str, Any] | None = None,
):
    """Create room, join guest, connect both WS peers, exchange ready, yield RoomPairSession."""
    code_c, create_data = create_room(base_url, design=design)
    assert code_c == 201, f"create_room failed: {code_c} {create_data}"
    room_id = create_data["room_id"]
    host_sid = create_data["session_id"]

    code_j, join_data = join_room(base_url, room_id)
    assert code_j == 200, f"join_room failed: {code_j} {join_data}"
    guest_sid = join_data["session_id"]

    initial_events: dict[str, list[dict[str, Any]]] = {"host": [], "guest": []}

    async with connect_ws(base_url, room_id, "host", host_sid) as host_ws:
        async with connect_ws(base_url, room_id, "guest", guest_sid) as guest_ws:
            guest_join_evt, g_skip = await recv_until(
                guest_ws,
                lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
            )
            initial_events["guest"].extend(g_skip + [guest_join_evt])

            host_sees_guest, h_skip = await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
            )
            initial_events["host"].extend(h_skip + [host_sees_guest])

            await send_json(host_ws, {"type": "participant_ready", "role": "host"})
            await send_json(guest_ws, {"type": "participant_ready", "role": "guest"})

            h_ready, h_skip2 = await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
            )
            g_ready, g_skip2 = await recv_until(
                guest_ws,
                lambda m: m.get("type") == "participant_ready" and m.get("role") == "host",
            )
            initial_events["host"].extend(h_skip2 + [h_ready])
            initial_events["guest"].extend(g_skip2 + [g_ready])

            code_g, room_state = get_room(base_url, room_id)
            assert code_g == 200, f"get_room failed: {code_g} {room_state}"
            assert room_state["status"] == "ready", f"Expected ready room, got {room_state}"
            assert room_state["occupancy"] == 2

            yield RoomPairSession(
                base_url=base_url,
                room_id=room_id,
                host_session_id=host_sid,
                guest_session_id=guest_sid,
                host_ws=host_ws,
                guest_ws=guest_ws,
                create_data=create_data,
                join_data=join_data,
                initial_events=initial_events,
            )


async def run_3_shot_ws_flow(
    base_url: str,
    design: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute full 3-shot capture lifecycle (shots 1, 2, 3) across a ready WS pair."""
    shots: list[dict[str, Any]] = []
    async with setup_ready_pair(base_url, design=design) as pair:
        for shot_num in (1, 2, 3):
            requester = pair.host_ws if shot_num % 2 == 1 else pair.guest_ws
            await send_json(requester, {"type": "capture_request", "capture_number": shot_num})

            h_sched, _ = await recv_until(
                pair.host_ws,
                lambda m, n=shot_num: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
            )
            g_sched, _ = await recv_until(
                pair.guest_ws,
                lambda m, n=shot_num: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
            )

            _, mid_state = get_room(base_url, pair.room_id)
            assert mid_state["status"] == "capturing"

            await send_json(pair.host_ws, {"type": "capture_complete", "capture_number": shot_num})
            await send_json(pair.guest_ws, {"type": "capture_complete", "capture_number": shot_num})

            expected_status = "completed" if shot_num == 3 else "ready"
            h_done, _ = await recv_until(
                pair.host_ws,
                lambda m, n=shot_num, s=expected_status: (
                    m.get("type") == "capture_complete"
                    and m.get("capture_number") == n
                    and m.get("capture_count") == n
                    and m.get("status") == s
                ),
            )
            g_done, _ = await recv_until(
                pair.guest_ws,
                lambda m, n=shot_num, s=expected_status: (
                    m.get("type") == "capture_complete"
                    and m.get("capture_number") == n
                    and m.get("capture_count") == n
                    and m.get("status") == s
                ),
            )
            _, post_state = get_room(base_url, pair.room_id)
            shots.append(
                {
                    "shot": shot_num,
                    "host_scheduled": h_sched,
                    "guest_scheduled": g_sched,
                    "host_complete": h_done,
                    "guest_complete": g_done,
                    "rest_after": post_state,
                }
            )

        return {
            "room_id": pair.room_id,
            "host_session_id": pair.host_session_id,
            "guest_session_id": pair.guest_session_id,
            "shots": shots,
        }
