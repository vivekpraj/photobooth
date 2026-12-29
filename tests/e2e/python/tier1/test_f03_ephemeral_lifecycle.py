"""Tier 1 Happy-Path E2E Tests for Feature F3: Ephemeral State, Grace & TTL Sweep."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from helpers.backend_client import (
    connect_ws,
    create_room,
    get_room,
    join_room,
    recv_until,
    run_3_shot_ws_flow,
    send_json,
    setup_ready_pair,
)


@pytest.mark.tier1
@pytest.mark.live
def test_f03_room_status_transitions_created_to_completed_and_retake(live_backend_url: str) -> None:
    """T1-F3-01: Room transitions created -> waiting -> connecting -> ready -> capturing -> completed -> ready."""

    async def _scenario() -> None:
        observed_statuses: list[str] = []

        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]
        observed_statuses.append(created["status"])
        assert created["status"] == "created"

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            await recv_until(host_ws, lambda m: m.get("type") == "participant_joined")
            _, after_host_ws = get_room(live_backend_url, room_id)
            observed_statuses.append(after_host_ws["status"])
            assert after_host_ws["status"] == "waiting"

            code_j, joined = join_room(live_backend_url, room_id)
            assert code_j == 200
            guest_sid = joined["session_id"]

            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws:
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                _, after_guest_ws = get_room(live_backend_url, room_id)
                observed_statuses.append(after_guest_ws["status"])
                assert after_guest_ws["status"] == "connecting"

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

                _, ready_state = get_room(live_backend_url, room_id)
                observed_statuses.append(ready_state["status"])
                assert ready_state["status"] == "ready"

                for shot in (1, 2, 3):
                    await send_json(host_ws, {"type": "capture_request", "capture_number": shot})
                    await recv_until(
                        host_ws,
                        lambda m, n=shot: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                    )
                    await recv_until(
                        guest_ws,
                        lambda m, n=shot: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                    )
                    _, cap_state = get_room(live_backend_url, room_id)
                    if shot == 1:
                        observed_statuses.append(cap_state["status"])
                    assert cap_state["status"] == "capturing"

                    await send_json(host_ws, {"type": "capture_complete", "capture_number": shot})
                    await send_json(guest_ws, {"type": "capture_complete", "capture_number": shot})
                    expected = "completed" if shot == 3 else "ready"
                    await recv_until(
                        host_ws,
                        lambda m, n=shot, s=expected: (
                            m.get("type") == "capture_complete"
                            and m.get("capture_number") == n
                            and m.get("status") == s
                        ),
                    )
                    await recv_until(
                        guest_ws,
                        lambda m, n=shot, s=expected: (
                            m.get("type") == "capture_complete"
                            and m.get("capture_number") == n
                            and m.get("status") == s
                        ),
                    )

                _, completed_state = get_room(live_backend_url, room_id)
                observed_statuses.append(completed_state["status"])
                assert completed_state["status"] == "completed"
                assert completed_state["capture_count"] == 3

                await send_json(guest_ws, {"type": "retake_request"})
                await recv_until(host_ws, lambda m: m.get("type") == "retake_request")
                await recv_until(guest_ws, lambda m: m.get("type") == "retake_request")

                _, retake_state = get_room(live_backend_url, room_id)
                observed_statuses.append(retake_state["status"])
                assert retake_state["status"] == "ready"
                assert retake_state["capture_count"] == 0

        assert observed_statuses == [
            "created",
            "waiting",
            "connecting",
            "ready",
            "capturing",
            "completed",
            "ready",
        ]

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f03_host_and_guest_reclaim_slot_with_session_id(live_backend_url: str) -> None:
    """T1-F3-02: Dropped participant reclaims original role using session_id within grace."""

    async def _scenario() -> None:
        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]

        code_j, joined = join_room(live_backend_url, room_id)
        assert code_j == 200
        guest_sid = joined["session_id"]

        async with connect_ws(live_backend_url, room_id, "host", host_sid) as host_ws:
            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws:
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await recv_until(
                    guest_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )

            disc_evt, _ = await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_disconnected" and m.get("role") == "guest",
            )
            assert disc_evt["grace_seconds"] >= 1

            rejoin_code, rejoin_data = join_room(live_backend_url, room_id, session_id=guest_sid)
            assert rejoin_code == 200, f"Guest reclaim failed: {rejoin_code} {rejoin_data}"
            assert rejoin_data["role"] == "guest"
            assert rejoin_data["session_id"] == guest_sid

            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws2:
                rejoined_evt, _ = await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                assert rejoined_evt["participants"]["guest"] is True
                await send_json(guest_ws2, {"type": "clock_sync_ping", "client_sent_at": 12345})
                pong, _ = await recv_until(guest_ws2, lambda m: m.get("type") == "clock_sync_pong")
                assert pong["client_sent_at"] == 12345

            _, room_state = get_room(live_backend_url, room_id)
            assert room_state["max_participants"] == 2
            assert room_state["occupancy"] <= 2

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f03_mid_capture_disconnect_aborts_safely(live_backend_url: str) -> None:
    """T1-F3-03: Disconnecting during active capture aborts safely without incrementing capture_count."""

    async def _scenario() -> None:
        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]
        code_j, joined = join_room(live_backend_url, room_id)
        assert code_j == 200
        guest_sid = joined["session_id"]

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

                await send_json(host_ws, {"type": "capture_request", "capture_number": 1})
                await recv_until(host_ws, lambda m: m.get("type") == "capture_scheduled")
                await recv_until(guest_ws, lambda m: m.get("type") == "capture_scheduled")

                _, mid_state = get_room(live_backend_url, room_id)
                assert mid_state["status"] == "capturing"

            disc_evt, _ = await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_disconnected" and m.get("role") == "guest",
            )
            assert disc_evt.get("capture_aborted") is True
            assert disc_evt.get("status") in {"waiting", "ready"}

            _, post_state = get_room(live_backend_url, room_id)
            assert post_state["capture_count"] == 0
            assert post_state["capture_status"] == "idle"
            assert post_state["status"] != "capturing"
            assert post_state["status"] in {"waiting", "ready"}

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f03_reconnected_peer_can_resume_and_complete_capture(live_backend_url: str) -> None:
    """T1-F3-04: After mid-capture disconnect, reconnecting peer resumes and completes all 3 shots."""

    async def _scenario() -> None:
        code_c, created = create_room(live_backend_url)
        assert code_c == 201
        room_id = created["room_id"]
        host_sid = created["session_id"]
        code_j, joined = join_room(live_backend_url, room_id)
        assert code_j == 200
        guest_sid = joined["session_id"]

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
                await send_json(host_ws, {"type": "capture_request", "capture_number": 1})
                await recv_until(host_ws, lambda m: m.get("type") == "capture_scheduled")

            await recv_until(
                host_ws,
                lambda m: m.get("type") == "participant_disconnected" and m.get("capture_aborted") is True,
            )

            rejoin_code, _ = join_room(live_backend_url, room_id, session_id=guest_sid)
            assert rejoin_code == 200

            async with connect_ws(live_backend_url, room_id, "guest", guest_sid) as guest_ws2:
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_joined" and m.get("role") == "guest",
                )
                await send_json(host_ws, {"type": "participant_ready", "role": "host"})
                await send_json(guest_ws2, {"type": "participant_ready", "role": "guest"})
                await recv_until(
                    host_ws,
                    lambda m: m.get("type") == "participant_ready" and m.get("role") == "guest",
                )

                for shot in (1, 2, 3):
                    await send_json(host_ws, {"type": "capture_request", "capture_number": shot})
                    await recv_until(
                        host_ws,
                        lambda m, n=shot: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                    )
                    await recv_until(
                        guest_ws2,
                        lambda m, n=shot: m.get("type") == "capture_scheduled" and m.get("capture_number") == n,
                    )
                    await send_json(host_ws, {"type": "capture_complete", "capture_number": shot})
                    await send_json(guest_ws2, {"type": "capture_complete", "capture_number": shot})
                    expected = "completed" if shot == 3 else "ready"
                    await recv_until(
                        host_ws,
                        lambda m, n=shot, s=expected: (
                            m.get("type") == "capture_complete"
                            and m.get("capture_number") == n
                            and m.get("status") == s
                        ),
                    )

                _, final_state = get_room(live_backend_url, room_id)
                assert final_state["capture_count"] == 3
                assert final_state["status"] == "completed"

    asyncio.run(_scenario())


@pytest.mark.tier1
@pytest.mark.live
def test_f03_zero_photo_files_and_db_files_on_disk(
    project_root: Path,
    live_backend_url: str,
) -> None:
    """T1-F3-05: Full 3-shot lifecycle creates zero image or database files anywhere in workspace."""
    forbidden_exts = {".jpg", ".jpeg", ".png", ".webp", ".db", ".sqlite", ".sqlite3"}
    skip_dirs = {".venv", "node_modules", ".git", ".next"}

    def _scan_forbidden() -> set[Path]:
        found: set[Path] = set()
        for path in project_root.rglob("*"):
            if any(part in skip_dirs for part in path.parts):
                continue
            if path.is_file() and path.suffix.lower() in forbidden_exts:
                found.add(path)
        return found

    before = _scan_forbidden()
    result = asyncio.run(run_3_shot_ws_flow(live_backend_url))
    assert result["shots"][-1]["rest_after"]["capture_count"] == 3
    after = _scan_forbidden()

    new_forbidden = sorted(str(p) for p in (after - before))
    assert not new_forbidden, f"Unexpected media/DB files written during session: {new_forbidden}"
    backend_forbidden = sorted(str(p) for p in after if (project_root / "backend") in p.parents)
    assert not backend_forbidden, f"Forbidden media/DB files found under backend/: {backend_forbidden}"


@pytest.mark.tier1
@pytest.mark.live
def test_f03_no_photo_payload_logged_by_server(isolated_backend_factory) -> None:
    """T1-F3-06: Backend server logs never contain photo payload signatures or base64 image blobs."""

    async def _run_session(base_url: str) -> None:
        async with setup_ready_pair(base_url) as pair:
            await send_json(
                pair.host_ws,
                {
                    "type": "design_updated",
                    "design": {
                        "website_theme": "darkroom",
                        "photostrip_format": "classic",
                        "visual_styling": "analog_nostalgic",
                        "caption": "Zero Logs",
                    },
                },
            )
            await recv_until(pair.guest_ws, lambda m: m.get("type") == "design_updated")
            await send_json(pair.host_ws, {"type": "capture_request", "capture_number": 1})
            await recv_until(pair.host_ws, lambda m: m.get("type") == "capture_scheduled")
            await send_json(pair.host_ws, {"type": "capture_complete", "capture_number": 1})
            await send_json(pair.guest_ws, {"type": "capture_complete", "capture_number": 1})
            await recv_until(pair.host_ws, lambda m: m.get("type") == "capture_complete")

    with isolated_backend_factory() as server:
        asyncio.run(_run_session(server.base_url))
        logs = server.read_logs()

    assert logs.strip(), "Expected captured uvicorn server logs to be non-empty"
    forbidden_markers = ("data:image/", "/9j/", "iVBORw0KGgo", "image/jpeg", "image/png")
    for marker in forbidden_markers:
        assert marker not in logs, f"Photo payload marker {marker!r} leaked into server logs"
