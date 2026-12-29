"""Tier 2 Boundary & Negative E2E Tests for Feature F4: WebSocket Signaling & Clock Sync."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from helpers.backend_client import (
    connect_ws,
    create_room,
    drain_events,
    get_room,
    recv_json,
    recv_until,
    send_json,
    setup_ready_pair,
)


@pytest.mark.tier2
@pytest.mark.live
def test_f04_third_ws_client_rejected_with_room_full(live_backend_url: str) -> None:
    """T2-F4-01: Third WS connection attempt is rejected with room_full error before close."""
    import websockets.exceptions

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            rejected = False
            try:
                async with connect_ws(
                    live_backend_url,
                    pair.room_id,
                    "guest",
                    "extra-third-client-sid",
                ) as third_ws:
                    msg = await recv_json(third_ws, timeout=3.0)
                    assert msg.get("type") == "error"
                    assert msg.get("code") == "room_full"
                    rejected = True
                    try:
                        await asyncio.wait_for(third_ws.wait_closed(), timeout=2.0)
                    except TimeoutError:
                        pass
            except (websockets.exceptions.InvalidStatus, websockets.exceptions.ConnectionClosed):
                rejected = True

            assert rejected, "3rd WS connection must be rejected with room_full"

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f04_ws_missing_or_expired_room_rejected(
    project_root: Path,
    live_backend_url: str,
    isolated_backend_factory,
) -> None:
    """T2-F4-02: Connecting WS to missing room or expired room is rejected cleanly."""
    import time
    import websockets.exceptions

    async def _expect_rejected(base_url: str, room_id: str, expected_codes: set[str]) -> None:
        rejected = False
        try:
            async with connect_ws(base_url, room_id, "host", "missing-sid") as ws:
                msg = await recv_json(ws, timeout=3.0)
                assert msg.get("type") == "error"
                assert msg.get("code") in expected_codes
                rejected = True
        except (websockets.exceptions.InvalidStatus, websockets.exceptions.ConnectionClosed):
            rejected = True
        assert rejected, f"Expected WS connection to {room_id} to be rejected"

    asyncio.run(_expect_rejected(live_backend_url, "NOPE99", {"room_not_found"}))

    env_overrides = {
        "ROOM_TTL_SECONDS": "1",
        "RECONNECT_GRACE_SECONDS": "1",
        "ROOM_CLEANUP_INTERVAL_SECONDS": "0.5",
    }
    with isolated_backend_factory(env_overrides=env_overrides) as server:
        _, created = create_room(server.base_url)
        room_id = created["room_id"]
        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline:
            code, _ = get_room(server.base_url, room_id)
            if code == 410:
                break
            time.sleep(0.25)
        asyncio.run(_expect_rejected(server.base_url, room_id, {"room_expired", "room_not_found"}))


@pytest.mark.tier2
@pytest.mark.live
def test_f04_capture_request_rejected_when_single_peer_or_already_capturing(
    live_backend_url: str,
) -> None:
    """T2-F4-03: capture_request is rejected when alone in waiting state or while already capturing."""

    async def _scenario() -> None:
        _, created = create_room(live_backend_url)
        room_id = created["room_id"]
        host_sid = created["session_id"]

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            await recv_until(host_ws, lambda m: m.get("type") == "participant_joined")
            await send_json(host_ws, {"type": "capture_request", "capture_number": 1})
            err1, _ = await recv_until(host_ws, lambda m: m.get("type") == "error")
            assert err1["type"] == "error"
            pending1 = await drain_events(host_ws, quiet_timeout=0.15)
            assert not any(e.get("type") == "capture_scheduled" for e in pending1)

        # Now test concurrent capture_request while already capturing
        async with setup_ready_pair(live_backend_url) as pair:
            await send_json(pair.host_ws, {"type": "capture_request", "capture_number": 1})
            await recv_until(pair.host_ws, lambda m: m.get("type") == "capture_scheduled")
            await recv_until(pair.guest_ws, lambda m: m.get("type") == "capture_scheduled")

            await send_json(pair.guest_ws, {"type": "capture_request", "capture_number": 2})
            err2, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "error")
            assert err2["type"] == "error"
            pending2 = await drain_events(pair.host_ws, quiet_timeout=0.15)
            assert not any(e.get("type") == "capture_scheduled" for e in pending2)

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f04_capture_complete_deduplicated_per_shot_and_role(live_backend_url: str) -> None:
    """T2-F4-04: Duplicate capture_complete from host/guest for shot 1 advances capture_count strictly 0->1."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            await send_json(pair.host_ws, {"type": "capture_request", "capture_number": 1})
            await recv_until(pair.host_ws, lambda m: m.get("type") == "capture_scheduled")
            await recv_until(pair.guest_ws, lambda m: m.get("type") == "capture_scheduled")

            for _ in range(3):
                await send_json(pair.host_ws, {"type": "capture_complete", "capture_number": 1})
            for _ in range(2):
                await send_json(pair.guest_ws, {"type": "capture_complete", "capture_number": 1})

            await recv_until(
                pair.host_ws,
                lambda m: m.get("type") == "capture_complete" and m.get("capture_count") == 1,
            )
            await drain_events(pair.host_ws, quiet_timeout=0.2)

            _, room_state = get_room(live_backend_url, pair.room_id)
            assert room_state["capture_count"] == 1
            assert room_state["status"] == "ready"

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f04_capture_complete_out_of_bounds_rejected(live_backend_url: str) -> None:
    """T2-F4-05: capture_complete with capture_number 0, 4, or -1 does not advance capture_count."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            for bad_num in (0, 4, -1):
                await send_json(pair.host_ws, {"type": "capture_complete", "capture_number": bad_num})
                await drain_events(pair.host_ws, quiet_timeout=0.15)
                _, state = get_room(live_backend_url, pair.room_id)
                assert state["capture_count"] == 0, f"capture_count mutated on bad capture_number={bad_num}"

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f04_design_updated_invalid_values_and_caption_61_rejected(live_backend_url: str) -> None:
    """T2-F4-06: Invalid theme or >60-char caption in design_updated is rejected without mutating state."""

    async def _scenario() -> None:
        initial = {
            "website_theme": "darkroom",
            "photostrip_format": "classic",
            "visual_styling": "subtle_elegant",
            "caption": "Valid",
        }
        async with setup_ready_pair(live_backend_url, design=initial) as pair:
            await send_json(
                pair.host_ws,
                {"type": "design_updated", "design": {**initial, "website_theme": "invalid_theme"}},
            )
            err1, _ = await recv_until(pair.host_ws, lambda m: m.get("type") == "error")
            assert err1["type"] == "error"

            await send_json(
                pair.guest_ws,
                {"type": "design_updated", "design": {**initial, "caption": "X" * 61}},
            )
            err2, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "error")
            assert err2["type"] == "error"

            _, state = get_room(live_backend_url, pair.room_id)
            assert state["design"] == initial

    asyncio.run(_scenario())


@pytest.mark.tier2
@pytest.mark.live
def test_f04_malformed_ws_json_does_not_crash_session(live_backend_url: str) -> None:
    """T2-F4-07: Malformed JSON or missing type over WS leaves session healthy for clock_sync_ping."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            await pair.host_ws.send("not{json")
            await drain_events(pair.host_ws, quiet_timeout=0.15)
            await send_json(pair.host_ws, {})
            await drain_events(pair.host_ws, quiet_timeout=0.15)

            await send_json(pair.host_ws, {"type": "clock_sync_ping", "client_sent_at": 7777})
            pong, _ = await recv_until(
                pair.host_ws,
                lambda m: m.get("type") == "clock_sync_pong" and m.get("client_sent_at") == 7777,
            )
            assert pong["client_sent_at"] == 7777
            assert isinstance(pong["server_time"], (int, float))

    asyncio.run(_scenario())
