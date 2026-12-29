"""Tier 2 Boundary & Negative E2E Tests for Feature F3: Ephemeral State, Grace & TTL Sweep."""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest

from helpers.backend_client import (
    connect_ws,
    create_room,
    get_room,
    join_room,
    parse_env_example,
    recv_json,
    recv_until,
    send_json,
)


@pytest.mark.tier2
@pytest.mark.live
def test_f03_wrong_session_id_cannot_hijack_during_grace(live_backend_url: str) -> None:
    """T2-F3-01: Forged session_id cannot hijack disconnected guest slot during grace."""

    async def _scenario() -> None:
        _, created = create_room(live_backend_url)
        room_id = created["room_id"]
        host_sid = created["session_id"]
        _, joined = join_room(live_backend_url, room_id)
        guest_sid = joined["session_id"]

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            async with connect_ws(live_backend_url, room_id, "guest", guest_sid):
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )

            await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_disconnected" and m.get("role") == "guest",
            )

            hijack_code, hijack_body = join_room(
                live_backend_url,
                room_id,
                session_id="forged-attacker-session-id",
            )
            assert hijack_code == 409, f"Expected 409 Conflict for forged session_id, got {hijack_code}: {hijack_body}"
            assert hijack_body.get("detail") == "room_full" or hijack_body.get("code") == "room_full"

            valid_code, valid_body = join_room(live_backend_url, room_id, session_id=guest_sid)
            assert valid_code == 200
            assert valid_body["role"] == "guest"
            assert valid_body["session_id"] == guest_sid

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f03_expired_room_blocks_get_join_and_ws(
    project_root: Path,
    isolated_backend_factory,
) -> None:
    """T2-F3-02: Expired room returns 410 on GET/POST join and rejects WS with room_expired."""
    import websockets.exceptions

    env_doc = parse_env_example(project_root / ".env.example")
    assert "ROOM_TTL_SECONDS" in env_doc, "ROOM_TTL_SECONDS must be documented in .env.example"

    env_overrides = {
        "ROOM_TTL_SECONDS": "1",
        "RECONNECT_GRACE_SECONDS": "1",
        "ROOM_CLEANUP_INTERVAL_SECONDS": "0.5",
    }
    with isolated_backend_factory(env_overrides=env_overrides) as server:
        c_code, created = create_room(server.base_url)
        assert c_code == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]

        deadline = time.monotonic() + 8.0
        last_code, last_body = 0, {}
        while time.monotonic() < deadline:
            last_code, last_body = get_room(server.base_url, room_id)
            if last_code == 410:
                break
            time.sleep(0.25)

        assert last_code == 410, f"Expected 410 room_expired after TTL elapsed, got {last_code} {last_body}"

        j_code, j_body = join_room(server.base_url, room_id)
        assert j_code == 410, f"Expected 410 on join for expired room, got {j_code} {j_body}"

        async def _ws_attempt() -> None:
            try:
                async with connect_ws(server.base_url, room_id, "host", host_sid) as ws:
                    msg = await recv_json(ws, timeout=3.0)
                    assert msg.get("type") == "error"
                    assert msg.get("code") in {"room_expired", "room_not_found"}
            except (websockets.exceptions.InvalidStatus, websockets.exceptions.ConnectionClosed):
                pass

        asyncio.run(_ws_attempt())


@pytest.mark.tier2
@pytest.mark.live
def test_f03_both_participants_disconnect_triggers_cleanup_expiry(
    project_root: Path,
    isolated_backend_factory,
) -> None:
    """T2-F3-03: When both participants disconnect and grace elapses, room expires and blocks reuse."""
    env_doc = parse_env_example(project_root / ".env.example")
    assert "RECONNECT_GRACE_SECONDS" in env_doc, "RECONNECT_GRACE_SECONDS must be documented in .env.example"

    env_overrides = {
        "ROOM_TTL_SECONDS": "4",
        "RECONNECT_GRACE_SECONDS": "1",
        "ROOM_CLEANUP_INTERVAL_SECONDS": "0.5",
    }

    async def _connect_and_drop_both(base_url: str) -> str:
        _, created = create_room(base_url)
        room_id = created["room_id"]
        _, joined = join_room(base_url, room_id)
        async with connect_ws(base_url, room_id, "host", created["session_id"]) as host_ws:
            async with connect_ws(base_url, room_id, "guest", joined["session_id"]):
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
        return room_id

    with isolated_backend_factory(env_overrides=env_overrides) as server:
        room_id = asyncio.run(_connect_and_drop_both(server.base_url))

        deadline = time.monotonic() + 8.0
        expired = False
        last_code, last_body = 0, {}
        while time.monotonic() < deadline:
            last_code, last_body = get_room(server.base_url, room_id)
            if last_code in {404, 410} or last_body.get("status") == "expired":
                expired = True
                break
            time.sleep(0.25)

        assert expired, f"Expected room to expire after both peers disconnected, got {last_code} {last_body}"


@pytest.mark.tier2
@pytest.mark.live
def test_f03_grace_reclaim_never_exceeds_two_person_cap(live_backend_url: str) -> None:
    """T2-F3-04: Repeated disconnect/reconnect cycles keep occupancy <= 2 and block 3rd join."""

    async def _scenario() -> None:
        _, created = create_room(live_backend_url)
        room_id = created["room_id"]
        host_sid = created["session_id"]
        _, joined = join_room(live_backend_url, room_id)
        guest_sid = joined["session_id"]

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            for _ in range(3):
                code_r, _ = join_room(live_backend_url, room_id, session_id=guest_sid)
                assert code_r == 200
                async with connect_ws(live_backend_url, room_id, "guest", guest_sid):
                    await recv_until(
                        host_ws,
                        lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                    )
                    _, state = get_room(live_backend_url, room_id)
                    assert state["occupancy"] == 2
                    assert state["max_participants"] == 2
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_disconnected" and m.get("role") == "guest",
                )

            third_code, third_body = join_room(live_backend_url, room_id)
            assert third_code == 409, f"Expected 409 after reconnect cycles, got {third_code} {third_body}"

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f03_mid_capture_disconnect_on_shot_2_preserves_shot_1(live_backend_url: str) -> None:
    """T2-F3-05: Mid-capture disconnect on shot 2 aborts shot 2 while preserving capture_count == 1."""

    async def _scenario() -> None:
        _, created = create_room(live_backend_url)
        room_id = created["room_id"]
        host_sid = created["session_id"]
        _, joined = join_room(live_backend_url, room_id)
        guest_sid = joined["session_id"]

        async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws:
            async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await send_json(host_ws, {"type": "participant_ready", "role": "host"})
                await send_json(guest_ws, {"type": "participant_ready", "role": "guest"})
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
                )
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "host",
                )

                # Complete shot 1
                await send_json(host_ws, {"type": "capture_request", "capture_number": 1})
                await recv_until(host_ws, lambda m: m.get("type") == "capture_scheduled")
                await recv_until(guest_ws, lambda m: m.get("type") == "capture_scheduled")
                await send_json(host_ws, {"type": "capture_complete", "capture_number": 1})
                await send_json(guest_ws, {"type": "capture_complete", "capture_number": 1})
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "capture_complete" and m.get("capture_count") == 1,
                )

                # Start shot 2, then host drops mid-capture
                await send_json(guest_ws, {"type": "capture_request", "capture_number": 2})
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "capture_scheduled" and m.get("capture_number") == 2,
                )
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "capture_scheduled" and m.get("capture_number") == 2,
                )

            disc_evt, _ = await recv_until(
                guest_ws,
                lambda m: m.get("type") == "participant_disconnected" and m.get("role") == "host",
            )
            assert disc_evt.get("capture_aborted") is True

            _, state = get_room(live_backend_url, room_id)
            assert state["capture_count"] == 1
            assert state["capture_status"] == "idle"
            assert state["status"] != "capturing"

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f03_concurrent_rooms_isolated_and_zero_storage(
    project_root: Path,
    live_backend_url: str,
) -> None:
    """T2-F3-06: 10 concurrent rooms maintain independent design, occupancy, and capture_count."""

    async def _run_room(idx: int) -> tuple[str, int]:
        theme = ("darkroom", "retro", "y2k", "minimal")[idx % 4]
        design = {
            "website_theme": theme,
            "photostrip_format": "classic",
            "visual_styling": "subtle_elegant",
            "caption": f"Room {idx}",
        }
        _, created = create_room(live_backend_url, design=design)
        room_id = created["room_id"]
        _, joined = join_room(live_backend_url, room_id)

        async with connect_ws(live_backend_url, room_id, "host", created["session_id"]) as h_ws:
            async with connect_ws(live_backend_url, room_id, "guest", joined["session_id"]) as g_ws:
                await recv_until(
                    h_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await send_json(h_ws, {"type": "participant_ready", "role": "host"})
                await send_json(g_ws, {"type": "participant_ready", "role": "guest"})
                await recv_until(
                    h_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
                )
                if idx % 2 == 0:
                    await send_json(h_ws, {"type": "capture_request", "capture_number": 1})
                    await recv_until(h_ws, lambda m: m.get("type") == "capture_scheduled")
                    await send_json(h_ws, {"type": "capture_complete", "capture_number": 1})
                    await send_json(g_ws, {"type": "capture_complete", "capture_number": 1})
                    await recv_until(
                        h_ws,
                        lambda m: m.get("type") == "capture_complete" and m.get("capture_count") == 1,
                    )

        _, final_state = get_room(live_backend_url, room_id)
        expected_count = 1 if idx % 2 == 0 else 0
        assert final_state["capture_count"] == expected_count
        assert final_state["design"]["website_theme"] == theme
        assert final_state["design"]["caption"] == f"Room {idx}"
        return room_id, expected_count

    async def _all_rooms() -> list[tuple[str, int]]:
        return await asyncio.gather(*(_run_room(i) for i in range(10)))

    results = asyncio.run(_all_rooms())
    assert len({rid for rid, _ in results}) == 10
    backend_db_or_media = [
        p
        for p in (project_root / "backend").rglob("*")
        if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".db", ".sqlite"}
    ]
    assert not backend_db_or_media
