"""Tier 1 Happy-Path E2E Tests for Feature F4: WebSocket Signaling & Clock Sync."""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest

from helpers.backend_client import (
    calibrate_clock,
    connect_ws,
    create_room,
    drain_events,
    get_ice_servers,
    get_room,
    join_room,
    parse_env_example,
    recv_until,
    send_json,
    setup_ready_pair,
)


@pytest.mark.tier1
@pytest.mark.live
def test_f04_ws_connect_emits_participant_joined(live_backend_url: str) -> None:
    """T1-F4-01: Connecting host and guest over WS emits participant_joined with schema."""

    async def _scenario() -> None:
        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]
        code_j, joined = join_room(live_backend_url, room_id)
        assert code_j == 200
        guest_sid = joined["session_id"]

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            host_evt, _ = await recv_until(host_ws, lambda m: m.get("type") == "participant_joined")
            assert host_evt["role"] == "host"
            assert host_evt["participants"]["host"] is True
            assert isinstance(host_evt["design"], dict)
            assert host_evt["capture_count"] == 0
            assert "status" in host_evt

            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws:
                guest_evt, _ = await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                host_sees_guest, _ = await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                for evt in (guest_evt, host_sees_guest):
                    assert evt["participants"] == {"host": True, "guest": True}
                    assert evt["capture_count"] == 0
                    assert isinstance(evt["design"], dict)

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_clock_sync_ping_returns_pong_with_server_time(live_backend_url: str) -> None:
    """T1-F4-02: clock_sync_ping returns clock_sync_pong echoing client_sent_at and valid server_time."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            before_ms = int(time.time() * 1000) - 5000
            sync_result = await calibrate_clock(pair.host_ws, samples=5)
            after_ms = int(time.time() * 1000) + 5000

            assert len(sync_result["pongs"]) == 5
            for pong in sync_result["pongs"]:
                assert pong["type"] == "clock_sync_pong"
                assert isinstance(pong["server_time"], (int, float))
                assert before_ms <= pong["server_time"] <= after_ms
            assert abs(sync_result["median_offset_ms"]) < 5000

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_webrtc_offer_answer_ice_relayed_with_from_role(live_backend_url: str) -> None:
    """T1-F4-03: offer, answer, and ice_candidate relay to peer with from role and no self-echo."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            offer_sdp = {"type": "offer", "sdp": "v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n"}
            await send_json(pair.host_ws, {"type": "offer", "sdp": offer_sdp})

            guest_offer, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "offer")
            assert guest_offer.get("from") == "host"
            assert guest_offer.get("sdp") == offer_sdp
            host_echoes = await drain_events(pair.host_ws, quiet_timeout=0.15)
            assert not any(e.get("type") == "offer" for e in host_echoes)

            answer_sdp = {"type": "answer", "sdp": "v=0\r\no=- 456 2 IN IP4 127.0.0.1\r\n"}
            await send_json(pair.guest_ws, {"type": "answer", "sdp": answer_sdp})

            host_answer, _ = await recv_until(pair.host_ws, lambda m: m.get("type") == "answer")
            assert host_answer.get("from") == "guest"
            assert host_answer.get("sdp") == answer_sdp

            cand_h = {"candidate": "candidate:1 1 UDP 2122252543 127.0.0.1 54400 typ host", "sdpMid": "0"}
            await send_json(pair.host_ws, {"type": "ice_candidate", "candidate": cand_h})
            guest_cand, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "ice_candidate")
            assert guest_cand.get("from") == "host"
            assert guest_cand.get("candidate") == cand_h

            cand_g = {"candidate": "candidate:2 1 UDP 2122252543 127.0.0.1 54401 typ host", "sdpMid": "0"}
            await send_json(pair.guest_ws, {"type": "ice_candidate", "candidate": cand_g})
            host_cand, _ = await recv_until(pair.host_ws, lambda m: m.get("type") == "ice_candidate")
            assert host_cand.get("from") == "guest"
            assert host_cand.get("candidate") == cand_g

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_participant_ready_relayed_and_transitions_to_ready(live_backend_url: str) -> None:
    """T1-F4-04: Both peers sending participant_ready transitions room status to 'ready'."""

    async def _scenario() -> None:
        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        code_j, joined = join_room(live_backend_url, room_id)
        assert code_j == 200

        async with connect_ws(live_backend_url, room_id, "host", created["session_id"]) as host_ws:
            async with connect_ws(live_backend_url, room_id, "guest", joined["session_id"]) as guest_ws:
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await send_json(host_ws, {"type": "participant_ready", "role": "host"})
                g_evt, _ = await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "host",
                )
                assert g_evt["role"] == "host"

                await send_json(guest_ws, {"type": "participant_ready", "role": "guest"})
                h_evt, _ = await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
                )
                assert h_evt["role"] == "guest"

                _, room_state = get_room(live_backend_url, room_id)
                assert room_state["status"] == "ready"

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_design_updated_syncs_to_both_peers_and_rest(live_backend_url: str) -> None:
    """T1-F4-05: design_updated syncs DesignConfig to both peers and persists on GET /rooms/{id}."""

    async def _scenario() -> None:
        new_design = {
            "website_theme": "retro",
            "photostrip_format": "polaroid",
            "visual_styling": "analog_nostalgic",
            "caption": "Paris '26",
        }
        async with setup_ready_pair(live_backend_url) as pair:
            await send_json(
                pair.guest_ws,
                {"type": "design_updated", "design": new_design, "updated_by": "guest"},
            )
            h_upd, _ = await recv_until(pair.host_ws, lambda m: m.get("type") == "design_updated")
            g_upd, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "design_updated")

            assert h_upd["design"] == new_design
            assert g_upd["design"] == new_design

            _, room_state = get_room(live_backend_url, pair.room_id)
            assert room_state["design"] == new_design

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_three_shot_capture_flow_and_retake(live_backend_url: str) -> None:
    """T1-F4-06: capture_request -> capture_scheduled (+3500ms) -> 3x capture_complete -> retake_request."""

    async def _scenario() -> None:
        async with setup_ready_pair(live_backend_url) as pair:
            for shot_num in (1, 2, 3):
                requester = pair.host_ws if shot_num % 2 == 1 else pair.guest_ws
                req_time_ms = int(time.time() * 1000)
                await send_json(requester, {"type": "capture_request", "capture_number": shot_num})

                h_sched, _ = await recv_until(
                    pair.host_ws,
                    lambda m, n=shot_num: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                )
                g_sched, _ = await recv_until(
                    pair.guest_ws,
                    lambda m, n=shot_num: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                )
                assert h_sched["capture_at"] == g_sched["capture_at"]
                assert h_sched["capture_number"] == shot_num
                delta_ms = h_sched["capture_at"] - req_time_ms
                assert 1500 <= delta_ms <= 10000, f"Unexpected capture_at delta: {delta_ms}ms"

                await send_json(pair.host_ws, {"type": "capture_complete", "capture_number": shot_num})
                await send_json(pair.guest_ws, {"type": "capture_complete", "capture_number": shot_num})
                expected_status = "completed" if shot_num == 3 else "ready"
                await recv_until(
                    pair.host_ws,
                    lambda m, n=shot_num, s=expected_status: (
                        m.get("type") == "capture_complete"
                        and m.get("capture_number") == n
                        and m.get("capture_count") == n
                        and m.get("status") == s
                    ),
                )
                await recv_until(
                    pair.guest_ws,
                    lambda m, n=shot_num, s=expected_status: (
                        m.get("type") == "capture_complete"
                        and m.get("capture_number") == n
                        and m.get("capture_count") == n
                        and m.get("status") == s
                    ),
                )

            _, pre_retake = get_room(live_backend_url, pair.room_id)
            assert pre_retake["capture_count"] == 3
            assert pre_retake["status"] == "completed"

            await send_json(pair.host_ws, {"type": "retake_request"})
            h_retake, _ = await recv_until(pair.host_ws, lambda m: m.get("type") == "retake_request")
            g_retake, _ = await recv_until(pair.guest_ws, lambda m: m.get("type") == "retake_request")
            assert h_retake["type"] == "retake_request"
            assert g_retake["type"] == "retake_request"

            _, post_retake = get_room(live_backend_url, pair.room_id)
            assert post_retake["capture_count"] == 0
            assert post_retake["capture_status"] == "idle"
            assert post_retake["status"] == "ready"

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f04_ice_servers_with_turn_env_config(
    project_root: Path,
    isolated_backend_factory,
) -> None:
    """T1-F4-07: GET /ice-servers generates ephemeral TURN credentials when TURN_SECRET is configured."""
    env_doc = parse_env_example(project_root / ".env.example")
    assert "TURN_URLS" in env_doc and "TURN_SECRET" in env_doc, (
        f"Expected TURN_URLS and TURN_SECRET documented in .env.example, found: {sorted(env_doc)}"
    )

    test_secret = "super-secret-coturn-hmac-key-not-to-leak"
    env_overrides = {
        "TURN_URLS": "turn:turn.example.com:3478?transport=udp",
        "TURN_SECRET": test_secret,
        "TURN_USERNAME": "",
        "TURN_CREDENTIAL": "",
    }
    with isolated_backend_factory(env_overrides=env_overrides) as server:
        status_code, data = get_ice_servers(server.base_url)

    assert status_code == 200, f"GET /ice-servers failed: {status_code} {data}"
    ice_servers = data.get("ice_servers")
    assert isinstance(ice_servers, list) and len(ice_servers) >= 2

    serialized = str(data)
    assert test_secret not in serialized, "Raw TURN_SECRET must NEVER be exposed in /ice-servers response"

    turn_entries = [
        entry
        for entry in ice_servers
        if "turn:" in str(entry.get("urls", "")) or "turns:" in str(entry.get("urls", ""))
    ]
    assert turn_entries, f"Expected TURN server entry in ice_servers, got: {ice_servers}"
    turn_entry = turn_entries[0]
    assert isinstance(turn_entry.get("username"), str) and len(turn_entry["username"]) > 0
    assert isinstance(turn_entry.get("credential"), str) and len(turn_entry["credential"]) > 0
    assert turn_entry["credential"] != test_secret
