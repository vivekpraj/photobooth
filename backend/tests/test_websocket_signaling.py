from __future__ import annotations

import itertools
import logging
import time

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import create_app
from app.models.room import PhotostripFormat, VisualStyling, WebsiteTheme


def _setup_room(client: TestClient) -> tuple[str, str, str]:
    host = client.post("/rooms").json()
    room_id = host["room_id"]
    guest = client.post(f"/rooms/{room_id}/join").json()
    return room_id, host["session_id"], guest["session_id"]


def test_ws_rejects_unknown_room() -> None:
    app = create_app()
    with TestClient(app) as client:
        with client.websocket_connect("/ws/MISSING1?role=host&session_id=abc") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "room_not_found"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4004


def test_ws_rejects_expired_room() -> None:
    now_holder = [1_796_270_000_000]
    app = create_app(room_ttl_seconds=5.0, clock_ms=lambda: now_holder[0])
    with TestClient(app) as client:
        host = client.post("/rooms").json()
        room_id = host["room_id"]
        now_holder[0] += 5000

        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host['session_id']}"
        ) as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "room_expired"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4010


def test_ws_rejects_invalid_params() -> None:
    app = create_app()
    with TestClient(app) as client:
        host = client.post("/rooms").json()
        room_id = host["room_id"]

        with client.websocket_connect(f"/ws/{room_id}?role=observer&session_id=abc") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "invalid_params"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4000

        with client.websocket_connect(f"/ws/{room_id}?role=host&session_id=") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "invalid_params"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4000


def test_ws_rejects_invalid_session() -> None:
    app = create_app()
    with TestClient(app) as client:
        host = client.post("/rooms").json()
        room_id = host["room_id"]

        # Wrong host session_id when only host slot exists
        with client.websocket_connect(f"/ws/{room_id}?role=host&session_id=wrong") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "invalid_session"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4003

        # Unclaimed guest slot
        with client.websocket_connect(f"/ws/{room_id}?role=guest&session_id=wrong") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "invalid_session"
            try:
                ws.receive_json()
                raise AssertionError("Expected websocket close")
            except WebSocketDisconnect as exc:
                assert exc.code == 4003


def test_ws_rejects_third_client_room_full() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)

        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                # 3rd client claiming guest or host with unknown session_id -> room_full (4009)
                for bad_role in ("guest", "host"):
                    with client.websocket_connect(
                        f"/ws/{room_id}?role={bad_role}&session_id=intruder-sid"
                    ) as third_ws:
                        err = third_ws.receive_json()
                        assert err["type"] == "error"
                        assert err["code"] == "room_full"
                        try:
                            third_ws.receive_json()
                            raise AssertionError("Expected websocket close")
                        except WebSocketDisconnect as exc:
                            assert exc.code == 4009

                # Host and Guest sockets remain functional
                host_ws.send_json({"type": "clock_sync_ping", "client_sent_at": 12345})
                pong = host_ws.receive_json()
                assert pong["type"] == "clock_sync_pong"


def test_clock_sync_ping_pong() -> None:
    now_holder = [1_796_270_123_456]
    app = create_app(clock_ms=lambda: now_holder[0])
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "clock_sync_ping", "client_sent_at": 999888})
                pong = host_ws.receive_json()
                assert pong == {
                    "type": "clock_sync_pong",
                    "client_sent_at": 999888,
                    "server_time": 1_796_270_123_456,
                }

                # Verify guest did not receive host's pong by triggering guest ping
                guest_ws.send_json({"type": "clock_sync_ping", "client_sent_at": 777666})
                guest_pong = guest_ws.receive_json()
                assert guest_pong["client_sent_at"] == 777666


def test_participant_joined_and_ready_transitions() -> None:
    app = create_app()
    with TestClient(app) as client:
        host = client.post("/rooms").json()
        room_id = host["room_id"]
        host_sid = host["session_id"]
        assert client.get(f"/rooms/{room_id}").json()["status"] == "created"

        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            joined_host = host_ws.receive_json()
            assert joined_host["type"] == "participant_joined"
            assert joined_host["role"] == "host"
            assert joined_host["participants"] == {"host": True, "guest": False}
            assert joined_host["status"] == "waiting"

            guest = client.post(f"/rooms/{room_id}/join").json()
            guest_sid = guest["session_id"]

            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                joined_guest = guest_ws.receive_json()
                host_sees_guest = host_ws.receive_json()
                for msg in (joined_guest, host_sees_guest):
                    assert msg["type"] == "participant_joined"
                    assert msg["role"] == "guest"
                    assert msg["participants"] == {"host": True, "guest": True}
                    assert msg["status"] == "connecting"

                host_ws.send_json({"type": "participant_ready"})
                peer_ready_1 = guest_ws.receive_json()
                assert peer_ready_1 == {
                    "type": "participant_ready",
                    "role": "host",
                    "status": "connecting",
                }

                guest_ws.send_json({"type": "participant_ready"})
                peer_ready_2 = host_ws.receive_json()
                assert peer_ready_2 == {
                    "type": "participant_ready",
                    "role": "guest",
                    "status": "ready",
                }

                # Confirm REST view reflects ready + 2/2 occupancy
                room_detail = client.get(f"/rooms/{room_id}").json()
                assert room_detail["status"] == "ready"
                assert room_detail["occupancy"] == 2
                assert room_detail["participants"] == {"host": True, "guest": True}


def test_webrtc_offer_answer_ice_relay() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                # Spoofed "from" must be overwritten with authenticated role
                host_ws.send_json(
                    {"type": "offer", "sdp": "v=0...", "from": "guest"}
                )
                relayed_offer = guest_ws.receive_json()
                assert relayed_offer == {
                    "type": "offer",
                    "sdp": "v=0...",
                    "from": "host",
                }

                guest_ws.send_json(
                    {"type": "answer", "sdp": "v=0answer...", "from": "host"}
                )
                relayed_answer = host_ws.receive_json()
                assert relayed_answer == {
                    "type": "answer",
                    "sdp": "v=0answer...",
                    "from": "guest",
                }

                # ICE candidate including null end-of-candidates
                host_ws.send_json(
                    {"type": "ice_candidate", "candidate": None, "from": "guest"}
                )
                relayed_ice = guest_ws.receive_json()
                assert relayed_ice == {
                    "type": "ice_candidate",
                    "candidate": None,
                    "from": "host",
                }


def test_design_updated_validation_and_broadcast() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                # Partial design update preserves other fields
                host_ws.send_json(
                    {
                        "type": "design_updated",
                        "design": {
                            "website_theme": "retro",
                            "caption": "Seoul x NYC",
                        },
                    }
                )
                expected_design = {
                    "website_theme": "retro",
                    "photostrip_format": "classic",
                    "visual_styling": "subtle_elegant",
                    "caption": "Seoul x NYC",
                }
                assert host_ws.receive_json() == {
                    "type": "design_updated",
                    "design": expected_design,
                    "updated_by": "host",
                }
                assert guest_ws.receive_json() == {
                    "type": "design_updated",
                    "design": expected_design,
                    "updated_by": "host",
                }

                # Invalid enum returns error to sender only
                guest_ws.send_json(
                    {
                        "type": "design_updated",
                        "design": {"photostrip_format": "bogus_format"},
                    }
                )
                err1 = guest_ws.receive_json()
                assert err1["type"] == "error"
                assert err1["code"] == "invalid_design"

                # Caption > 60 chars returns error to sender only
                guest_ws.send_json(
                    {
                        "type": "design_updated",
                        "design": {"caption": "a" * 61},
                    }
                )
                err2 = guest_ws.receive_json()
                assert err2["type"] == "error"
                assert err2["code"] == "invalid_design"

                # Confirm REST reflects valid design unchanged by rejected updates
                assert client.get(f"/rooms/{room_id}").json()["design"] == expected_design


def test_capture_3_shots_dedup_and_retake() -> None:
    now_holder = [1_796_270_000_000]
    app = create_app(clock_ms=lambda: now_holder[0])
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                # Reject capture_request before ready
                host_ws.send_json({"type": "capture_request"})
                err_not_ready = host_ws.receive_json()
                assert err_not_ready["type"] == "error"
                assert err_not_ready["code"] == "room_not_ready"

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws.receive_json()
                guest_ws.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

                # Shot 1 triggered by host
                host_ws.send_json({"type": "capture_request"})
                sched_h = host_ws.receive_json()
                sched_g = guest_ws.receive_json()
                assert sched_h["type"] == "capture_scheduled"
                assert sched_h["capture_number"] == 1
                assert sched_h["capture_at"] == now_holder[0] + 3500
                assert sched_g == sched_h

                # Concurrent capture_request while capturing -> capture_in_progress
                guest_ws.send_json({"type": "capture_request"})
                err_busy = guest_ws.receive_json()
                assert err_busy["type"] == "error"
                assert err_busy["code"] == "capture_in_progress"

                # Host sends capture_complete(1) twice -> count remains 0 until guest confirms
                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                mid_detail = client.get(f"/rooms/{room_id}").json()
                assert mid_detail["capture_count"] == 0
                assert mid_detail["capture_status"] == "transferring"

                # Guest confirms shot 1 -> advances 0 -> 1
                guest_ws.send_json({"type": "capture_complete", "capture_number": 1})
                done_h = host_ws.receive_json()
                done_g = guest_ws.receive_json()
                assert done_h == {
                    "type": "capture_complete",
                    "capture_number": 1,
                    "capture_count": 1,
                    "status": "ready",
                }
                assert done_g == done_h

                # Late duplicate capture_complete(1) from guest is ignored idempotently
                guest_ws.send_json({"type": "capture_complete", "capture_number": 1})

                # Shot 2 (triggered by guest) and Shot 3
                for shot_num, starter in ((2, guest_ws), (3, host_ws)):
                    starter.send_json({"type": "capture_request"})
                    s1 = host_ws.receive_json()
                    s2 = guest_ws.receive_json()
                    assert s1["type"] == "capture_scheduled"
                    assert s1["capture_number"] == shot_num
                    assert s2 == s1

                    host_ws.send_json({"type": "capture_complete", "capture_number": shot_num})
                    guest_ws.send_json({"type": "capture_complete", "capture_number": shot_num})
                    c1 = host_ws.receive_json()
                    c2 = guest_ws.receive_json()
                    expected_status = "completed" if shot_num == 3 else "ready"
                    assert c1 == {
                        "type": "capture_complete",
                        "capture_number": shot_num,
                        "capture_count": shot_num,
                        "status": expected_status,
                    }
                    assert c2 == c1

                # Shot 4 rejected as session_completed
                host_ws.send_json({"type": "capture_request"})
                err_done = host_ws.receive_json()
                assert err_done["type"] == "error"
                assert err_done["code"] == "session_completed"

                # Retake resets completed -> ready, capture_count=0
                guest_ws.send_json({"type": "retake_request"})
                r1 = host_ws.receive_json()
                r2 = guest_ws.receive_json()
                assert r1 == {
                    "type": "retake_request",
                    "status": "ready",
                    "capture_count": 0,
                    "capture_status": "idle",
                    "requested_by": "guest",
                }
                assert r2 == r1

                # New Shot 1 works after retake
                host_ws.send_json({"type": "capture_request"})
                new_sched = host_ws.receive_json()
                assert new_sched["type"] == "capture_scheduled"
                assert new_sched["capture_number"] == 1
                _ = guest_ws.receive_json()


def test_mid_capture_disconnect_safe_abort_and_reconnect() -> None:
    app = create_app(reconnect_grace_seconds=5.0)
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws.receive_json()
                guest_ws.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

                # Complete Shot 1
                host_ws.send_json({"type": "capture_request"})
                _ = host_ws.receive_json()
                _ = guest_ws.receive_json()
                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                guest_ws.send_json({"type": "capture_complete", "capture_number": 1})
                _ = host_ws.receive_json()
                _ = guest_ws.receive_json()

                # Start Shot 2, Host confirms, then Guest drops mid-capture
                host_ws.send_json({"type": "capture_request"})
                _ = host_ws.receive_json()
                _ = guest_ws.receive_json()
                host_ws.send_json({"type": "capture_complete", "capture_number": 2})

            # Guest WS exited -> Host receives participant_disconnected with capture_aborted=True
            disc = host_ws.receive_json()
            assert disc["type"] == "participant_disconnected"
            assert disc["role"] == "guest"
            assert disc["capture_aborted"] is True
            assert disc["status"] == "waiting"

            detail = client.get(f"/rooms/{room_id}").json()
            assert detail["capture_count"] == 1
            assert detail["capture_status"] == "idle"

            # During grace, 3rd WS still rejected as room_full
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id=stranger"
            ) as third_ws:
                err = third_ws.receive_json()
                assert err["code"] == "room_full"

            # Original Guest reconnects with original session_id
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws2:
                j_guest = guest_ws2.receive_json()
                j_host = host_ws.receive_json()
                assert j_guest["type"] == "participant_joined"
                assert j_guest["capture_count"] == 1
                assert j_host["status"] == "connecting"

                guest_ws2.send_json({"type": "participant_ready"})
                ready_msg = host_ws.receive_json()
                # Note: host stayed ready, so guest becoming ready -> status="ready"
                assert ready_msg["status"] == "ready"

                # Retry and complete Shot 2
                host_ws.send_json({"type": "capture_request"})
                s_h = host_ws.receive_json()
                s_g = guest_ws2.receive_json()
                assert s_h["capture_number"] == 2
                assert s_g["capture_number"] == 2
                host_ws.send_json({"type": "capture_complete", "capture_number": 2})
                guest_ws2.send_json({"type": "capture_complete", "capture_number": 2})
                done = host_ws.receive_json()
                assert done["capture_count"] == 2
                _ = guest_ws2.receive_json()


def test_stale_socket_replacement() -> None:
    app = create_app(reconnect_grace_seconds=5.0)
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws1:
                _ = guest_ws1.receive_json()
                _ = host_ws.receive_json()

                # Open replacement guest_ws2 before closing guest_ws1
                with client.websocket_connect(
                    f"/ws/{room_id}?role=guest&session_id={guest_sid}"
                ) as guest_ws2:
                    joined2 = guest_ws2.receive_json()
                    assert joined2["type"] == "participant_joined"
                    host_joined2 = host_ws.receive_json()
                    assert host_joined2["type"] == "participant_joined"

                    # guest_ws1 should be closed with 4001
                    try:
                        guest_ws1.receive_json()
                        raise AssertionError("Expected stale socket close")
                    except WebSocketDisconnect as exc:
                        assert exc.code == 4001

                    # Host must NOT receive participant_disconnected; guest_ws2 works normally
                    guest_ws2.send_json({"type": "participant_ready"})
                    ready_on_host = host_ws.receive_json()
                    assert ready_on_host["type"] == "participant_ready"
                    assert ready_on_host["role"] == "guest"


def test_grace_period_expiration() -> None:
    # 1. Guest disconnect grace expires -> guest slot freed so a new guest can join
    app1 = create_app(reconnect_grace_seconds=0.15)
    with TestClient(app1) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

            _ = host_ws.receive_json()  # participant_disconnected
            time.sleep(0.30)

            detail = client.get(f"/rooms/{room_id}").json()
            assert detail["occupancy"] == 1
            assert detail["participants"] == {"host": True, "guest": False}
            assert detail["status"] == "waiting"

            new_guest = client.post(f"/rooms/{room_id}/join")
            assert new_guest.status_code == 200
            assert new_guest.json()["role"] == "guest"
            assert new_guest.json()["session_id"] != guest_sid

    # 2. Host disconnect grace expires -> room EXPIRED (410)
    app2 = create_app(reconnect_grace_seconds=0.15)
    with TestClient(app2) as client:
        room_id, host_sid, _guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()

        time.sleep(0.30)
        resp = client.get(f"/rooms/{room_id}")
        assert resp.status_code == 410
        assert resp.json()["code"] == "room_expired"


def test_zero_photo_payload_rejection_and_no_logging(caplog) -> None:
    secret_b64_marker = "SUPER_SECRET_JPEG_BASE64_PAYLOAD_XYZ"
    data_url = f"data:image/jpeg;base64,{secret_b64_marker}"
    binary_marker = b"\xff\xd8\xff\xe0JFIF_BINARY_MARKER"

    app = create_app()
    with caplog.at_level(logging.DEBUG):
        with TestClient(app) as client:
            room_id, host_sid, _guest_sid = _setup_room(client)

            # 1. JSON with data:image/ or forbidden photo key -> photo_payload_rejected
            with client.websocket_connect(
                f"/ws/{room_id}?role=host&session_id={host_sid}"
            ) as ws:
                _ = ws.receive_json()

                ws.send_json({"type": "offer", "image": data_url})
                err_photo = ws.receive_json()
                assert err_photo["type"] == "error"
                assert err_photo["code"] == "photo_payload_rejected"

                # 2. >64 KB text frame -> payload_too_large & close 1009
                oversized = '{"type":"clock_sync_ping","client_sent_at":1,"pad":"' + ("A" * 66000) + '"}'
                ws.send_text(oversized)
                err_big = ws.receive_json()
                assert err_big["type"] == "error"
                assert err_big["code"] == "payload_too_large"
                try:
                    ws.receive_json()
                    raise AssertionError("Expected close 1009")
                except WebSocketDisconnect as exc:
                    assert exc.code == 1009

            # 3. Binary frame -> binary_not_allowed & close 4008
            with client.websocket_connect(
                f"/ws/{room_id}?role=host&session_id={host_sid}"
            ) as ws2:
                _ = ws2.receive_json()
                ws2.send_bytes(binary_marker)
                err_bin = ws2.receive_json()
                assert err_bin["type"] == "error"
                assert err_bin["code"] == "binary_not_allowed"
                try:
                    ws2.receive_json()
                    raise AssertionError("Expected close 4008")
                except WebSocketDisconnect as exc:
                    assert exc.code == 4008

            # Verify room metadata never holds photo payloads
            room_resp = client.get(f"/rooms/{room_id}")
            assert room_resp.status_code == 200
            assert secret_b64_marker not in room_resp.text
            assert "data:image/" not in room_resp.text

    assert secret_b64_marker not in caplog.text
    assert "data:image/" not in caplog.text
    assert "JFIF_BINARY_MARKER" not in caplog.text


def test_ws_design_updated_all_64_combos_and_caption_boundaries() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                combos = list(
                    itertools.product(WebsiteTheme, PhotostripFormat, VisualStyling)
                )
                assert len(combos) == 64
                for idx, (theme, fmt, style) in enumerate(combos):
                    sender_ws = host_ws if idx % 2 == 0 else guest_ws
                    sender_role = "host" if idx % 2 == 0 else "guest"
                    sender_ws.send_json(
                        {
                            "type": "design_updated",
                            "design": {
                                "website_theme": theme.value,
                                "photostrip_format": fmt.value,
                                "visual_styling": style.value,
                            },
                        }
                    )
                    expected = {
                        "type": "design_updated",
                        "design": {
                            "website_theme": theme.value,
                            "photostrip_format": fmt.value,
                            "visual_styling": style.value,
                            "caption": "",
                        },
                        "updated_by": sender_role,
                    }
                    assert host_ws.receive_json() == expected
                    assert guest_ws.receive_json() == expected

                # 60 ASCII chars
                cap_ascii = "b" * 60
                host_ws.send_json(
                    {"type": "design_updated", "design": {"caption": cap_ascii}}
                )
                msg_h = host_ws.receive_json()
                msg_g = guest_ws.receive_json()
                assert msg_h["design"]["caption"] == cap_ascii
                assert msg_g == msg_h

                # 60 Unicode chars
                cap_uni = ("🌟" * 30) + ("한" * 30)
                assert len(cap_uni) == 60
                guest_ws.send_json(
                    {"type": "design_updated", "design": {"caption": cap_uni}}
                )
                msg_h2 = host_ws.receive_json()
                msg_g2 = guest_ws.receive_json()
                assert msg_h2["design"]["caption"] == cap_uni
                assert msg_g2 == msg_h2

                # None -> "" coercion
                host_ws.send_json(
                    {"type": "design_updated", "design": {"caption": None}}
                )
                msg_h3 = host_ws.receive_json()
                msg_g3 = guest_ws.receive_json()
                assert msg_h3["design"]["caption"] == ""
                assert msg_g3 == msg_h3

                # 61-char caption -> invalid_design to sender only
                guest_ws.send_json(
                    {"type": "design_updated", "design": {"caption": "c" * 61}}
                )
                err_61 = guest_ws.receive_json()
                assert err_61["type"] == "error"
                assert err_61["code"] == "invalid_design"

                # website_theme=None -> invalid_design to sender only
                guest_ws.send_json(
                    {"type": "design_updated", "design": {"website_theme": None}}
                )
                err_null = guest_ws.receive_json()
                assert err_null["type"] == "error"
                assert err_null["code"] == "invalid_design"

                # Confirm host_ws received nothing from either rejected update
                guest_ws.send_json(
                    {"type": "design_updated", "design": {"caption": "clean"}}
                )
                host_next = host_ws.receive_json()
                guest_next = guest_ws.receive_json()
                assert host_next["type"] == "design_updated"
                assert host_next["design"]["caption"] == "clean"
                assert guest_next == host_next


def test_ws_third_client_4009_during_grace_both_roles() -> None:
    app = create_app(reconnect_grace_seconds=5.0)
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws.receive_json()
                guest_ws.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

            # Guest disconnected outside capture -> host gets participant_disconnected (capture_aborted=False)
            disc = host_ws.receive_json()
            assert disc["type"] == "participant_disconnected"
            assert disc["role"] == "guest"
            assert disc["capture_aborted"] is False
            assert disc["status"] == "waiting"

            # During grace, 3rd WS claiming guest or host with unknown sid -> 4009 room_full
            for bad_role in ("guest", "host"):
                with client.websocket_connect(
                    f"/ws/{room_id}?role={bad_role}&session_id=intruder-sid"
                ) as third_ws:
                    err = third_ws.receive_json()
                    assert err["type"] == "error"
                    assert err["code"] == "room_full"
                    try:
                        third_ws.receive_json()
                        raise AssertionError("Expected websocket close 4009")
                    except WebSocketDisconnect as exc:
                        assert exc.code == 4009

            # Original guest reconnects cleanly and host receives participant_joined (no error)
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws2:
                j_guest = guest_ws2.receive_json()
                j_host = host_ws.receive_json()
                assert j_guest["type"] == "participant_joined"
                assert j_host["type"] == "participant_joined"
                assert j_host["status"] == "connecting"

                guest_ws2.send_json({"type": "participant_ready"})
                ready_msg = host_ws.receive_json()
                assert ready_msg == {
                    "type": "participant_ready",
                    "role": "guest",
                    "status": "ready",
                }


def test_capture_out_of_order_invalid_numbers_and_full_retake_cycle() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws.receive_json()
                guest_ws.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

                # Wrong capture_number on capture_request before shot 1
                host_ws.send_json({"type": "capture_request", "capture_number": 2})
                err_num = host_ws.receive_json()
                assert err_num["type"] == "error"
                assert err_num["code"] == "invalid_capture_number"

                # retake_request rejected when not completed
                guest_ws.send_json({"type": "retake_request"})
                err_retake = guest_ws.receive_json()
                assert err_retake["type"] == "error"
                assert err_retake["code"] == "invalid_state"

                # Start Shot 1
                host_ws.send_json({"type": "capture_request"})
                assert host_ws.receive_json()["capture_number"] == 1
                assert guest_ws.receive_json()["capture_number"] == 1

                # Out-of-order capture_complete(2) during shot 1
                guest_ws.send_json({"type": "capture_complete", "capture_number": 2})
                err_ooo = guest_ws.receive_json()
                assert err_ooo["type"] == "error"
                assert err_ooo["code"] == "invalid_capture_state"
                mid = client.get(f"/rooms/{room_id}").json()
                assert mid["status"] == "capturing"
                assert mid["capture_count"] == 0

                # Invalid capture_numbers (0, 4, True, "1")
                for bad_num in (0, 4, True, "1"):
                    guest_ws.send_json(
                        {"type": "capture_complete", "capture_number": bad_num}
                    )
                    err_bad = guest_ws.receive_json()
                    assert err_bad["type"] == "error"
                    assert err_bad["code"] == "invalid_capture_state"

                # Complete Shot 1 normally
                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                guest_ws.send_json({"type": "capture_complete", "capture_number": 1})
                c1_h = host_ws.receive_json()
                c1_g = guest_ws.receive_json()
                assert c1_h["type"] == "capture_complete"
                assert c1_h["capture_count"] == 1
                assert c1_g == c1_h

                # Start Shot 2, send late capture_complete(1) during active shot 2
                guest_ws.send_json({"type": "capture_request"})
                assert host_ws.receive_json()["capture_number"] == 2
                assert guest_ws.receive_json()["capture_number"] == 2

                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                err_late = host_ws.receive_json()
                assert err_late["type"] == "error"
                assert err_late["code"] == "invalid_capture_state"

                # Complete Shot 2 and Shot 3
                host_ws.send_json({"type": "capture_complete", "capture_number": 2})
                guest_ws.send_json({"type": "capture_complete", "capture_number": 2})
                assert host_ws.receive_json()["capture_count"] == 2
                assert guest_ws.receive_json()["capture_count"] == 2

                host_ws.send_json({"type": "capture_request"})
                assert host_ws.receive_json()["capture_number"] == 3
                assert guest_ws.receive_json()["capture_number"] == 3
                host_ws.send_json({"type": "capture_complete", "capture_number": 3})
                guest_ws.send_json({"type": "capture_complete", "capture_number": 3})
                c3_h = host_ws.receive_json()
                c3_g = guest_ws.receive_json()
                assert c3_h["status"] == "completed"
                assert c3_g == c3_h

                # Retake reset
                host_ws.send_json({"type": "retake_request"})
                ret_h = host_ws.receive_json()
                ret_g = guest_ws.receive_json()
                assert ret_h["type"] == "retake_request"
                assert ret_h["status"] == "ready"
                assert ret_h["capture_count"] == 0
                assert ret_h["capture_status"] == "idle"
                assert ret_g == ret_h

                # Full post-retake 3-shot cycle requiring both acks per shot
                for shot_num in (1, 2, 3):
                    host_ws.send_json({"type": "capture_request"})
                    assert host_ws.receive_json()["capture_number"] == shot_num
                    assert guest_ws.receive_json()["capture_number"] == shot_num

                    host_ws.send_json(
                        {"type": "capture_complete", "capture_number": shot_num}
                    )
                    # Only host acked -> count must still be shot_num - 1
                    state_mid = client.get(f"/rooms/{room_id}").json()
                    assert state_mid["capture_count"] == shot_num - 1
                    assert state_mid["capture_status"] == "transferring"

                    guest_ws.send_json(
                        {"type": "capture_complete", "capture_number": shot_num}
                    )
                    done_h = host_ws.receive_json()
                    done_g = guest_ws.receive_json()
                    expected_status = "completed" if shot_num == 3 else "ready"
                    assert done_h == {
                        "type": "capture_complete",
                        "capture_number": shot_num,
                        "capture_count": shot_num,
                        "status": expected_status,
                    }
                    assert done_g == done_h


def test_stale_socket_replacement_when_ready_and_during_capturing() -> None:
    app = create_app(reconnect_grace_seconds=5.0)
    with TestClient(app) as client:
        # Sub-case A: replacement when status == ready (idle)
        room_id_a, host_sid_a, guest_sid_a = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id_a}?role=host&session_id={host_sid_a}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id_a}?role=guest&session_id={guest_sid_a}"
            ) as guest_ws1:
                _ = guest_ws1.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws1.receive_json()
                guest_ws1.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()
                assert client.get(f"/rooms/{room_id_a}").json()["status"] == "ready"

                with client.websocket_connect(
                    f"/ws/{room_id_a}?role=guest&session_id={guest_sid_a}"
                ) as guest_ws2:
                    try:
                        guest_ws1.receive_json()
                        raise AssertionError("Expected stale socket close 4001")
                    except WebSocketDisconnect as exc:
                        assert exc.code == 4001

                    joined_g2 = guest_ws2.receive_json()
                    joined_h = host_ws.receive_json()
                    # No participant_disconnected emitted on idle replacement
                    assert joined_g2["type"] == "participant_joined"
                    assert joined_h["type"] == "participant_joined"
                    assert joined_h["status"] == "connecting"

                    guest_ws2.send_json({"type": "participant_ready"})
                    ready_h = host_ws.receive_json()
                    assert ready_h == {
                        "type": "participant_ready",
                        "role": "guest",
                        "status": "ready",
                    }

                    host_ws.send_json({"type": "capture_request"})
                    assert host_ws.receive_json()["type"] == "capture_scheduled"
                    assert guest_ws2.receive_json()["type"] == "capture_scheduled"

        # Sub-case B: replacement during status == capturing (transferring)
        room_id_b, host_sid_b, guest_sid_b = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id_b}?role=host&session_id={host_sid_b}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id_b}?role=guest&session_id={guest_sid_b}"
            ) as guest_ws1:
                _ = guest_ws1.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws1.receive_json()
                guest_ws1.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "capture_request"})
                assert host_ws.receive_json()["capture_number"] == 1
                assert guest_ws1.receive_json()["capture_number"] == 1
                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                pre_replace = client.get(f"/rooms/{room_id_b}").json()
                assert pre_replace["status"] == "capturing"
                assert pre_replace["capture_status"] == "transferring"

                with client.websocket_connect(
                    f"/ws/{room_id_b}?role=guest&session_id={guest_sid_b}"
                ) as guest_ws2:
                    try:
                        guest_ws1.receive_json()
                        raise AssertionError("Expected stale socket close 4001")
                    except WebSocketDisconnect as exc:
                        assert exc.code == 4001

                    disc_h = host_ws.receive_json()
                    assert disc_h["type"] == "participant_disconnected"
                    assert disc_h["role"] == "guest"
                    assert disc_h["capture_aborted"] is True
                    assert disc_h["status"] == "connecting"

                    joined_h = host_ws.receive_json()
                    joined_g2 = guest_ws2.receive_json()
                    assert joined_h["type"] == "participant_joined"
                    assert joined_h["status"] == "connecting"
                    assert joined_g2["type"] == "participant_joined"
                    assert joined_g2["status"] == "connecting"

                    detail = client.get(f"/rooms/{room_id_b}").json()
                    assert detail["capture_status"] == "idle"
                    assert detail["status"] == "connecting"
                    assert detail["capture_count"] == 0

                    guest_ws2.send_json({"type": "participant_ready"})
                    ready_h = host_ws.receive_json()
                    assert ready_h == {
                        "type": "participant_ready",
                        "role": "guest",
                        "status": "ready",
                    }

                    # Re-trigger Shot 1 and complete all 3 shots cleanly
                    for shot_num in (1, 2, 3):
                        host_ws.send_json({"type": "capture_request"})
                        assert host_ws.receive_json()["capture_number"] == shot_num
                        assert guest_ws2.receive_json()["capture_number"] == shot_num
                        host_ws.send_json(
                            {"type": "capture_complete", "capture_number": shot_num}
                        )
                        guest_ws2.send_json(
                            {"type": "capture_complete", "capture_number": shot_num}
                        )
                        done_h = host_ws.receive_json()
                        done_g = guest_ws2.receive_json()
                        assert done_h["capture_count"] == shot_num
                        assert done_g == done_h

                    final_detail = client.get(f"/rooms/{room_id_b}").json()
                    assert final_detail["status"] == "completed"
                    assert final_detail["capture_count"] == 3


def test_zero_photo_payload_dict_keys_and_nested_blocked() -> None:
    app = create_app()
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws:
                _ = guest_ws.receive_json()
                _ = host_ws.receive_json()

                blocked_payloads = [
                    {
                        "type": "offer",
                        "sdp": "v=0",
                        "meta": {"data:image/jpeg;base64,KEY_LEAK_1": 1},
                    },
                    {
                        "type": "offer",
                        "sdp": "v=0",
                        "  DATA:IMAGE/png;base64,KEY_LEAK_2": True,
                    },
                    {
                        "type": "ice_candidate",
                        "candidate": [{"nested": "  data:image/webp;base64,VAL_LEAK"}],
                    },
                    {
                        "type": "offer",
                        "sdp": "v=0",
                        "extra": [{"frame_data": "RAW_FRAME_BYTES"}],
                    },
                    {
                        "type": "offer",
                        "sdp": "data: application/octet-stream;base64,QUFB",
                    },
                    {
                        "type": "offer",
                        "sdp": "data:application/octet-stream ;base64,QUFB",
                    },
                    {
                        "type": "offer",
                        "sdp": "data:application/octet-stream;charset=utf-8;base64,QUFB",
                    },
                ]
                for payload in blocked_payloads:
                    host_ws.send_json(payload)
                    err = host_ws.receive_json()
                    assert err["type"] == "error"
                    assert err["code"] == "photo_payload_rejected"

                # Malformed sdp / candidate types rejected
                host_ws.send_json({"type": "offer", "sdp": 123})
                assert host_ws.receive_json()["code"] == "invalid_message"
                host_ws.send_json({"type": "ice_candidate", "candidate": 123})
                assert host_ws.receive_json()["code"] == "invalid_message"

                # Valid offer with untrusted extra key -> extra key stripped, peer receives nothing from blocked payloads
                host_ws.send_json(
                    {
                        "type": "offer",
                        "sdp": "v=0-clean",
                        "untrusted_extra": "strip_me",
                        "from": "guest",
                    }
                )
                relayed_offer = guest_ws.receive_json()
                assert relayed_offer == {
                    "type": "offer",
                    "sdp": "v=0-clean",
                    "from": "host",
                }

                # Valid ice_candidate with untrusted extra keys -> stripped at both top & nested levels
                host_ws.send_json(
                    {
                        "type": "ice_candidate",
                        "candidate": {
                            "candidate": "candidate:1 1 UDP 123 127.0.0.1 5000 typ host",
                            "sdpMid": "0",
                            "evil_nested": "drop_me",
                        },
                        "untrusted_top": "drop_me",
                    }
                )
                relayed_ice = guest_ws.receive_json()
                assert relayed_ice == {
                    "type": "ice_candidate",
                    "candidate": {
                        "candidate": "candidate:1 1 UDP 123 127.0.0.1 5000 typ host",
                        "sdpMid": "0",
                    },
                    "from": "host",
                }


def test_runtime_logging_audit_zero_sensitive_leakage(caplog, monkeypatch) -> None:
    turn_secret = "CANARY_TURN_HMAC_SECRET_999"
    monkeypatch.setenv("TURN_SECRET", turn_secret)
    monkeypatch.setenv("TURN_URLS", "turn:turn.example.com:3478")
    monkeypatch.delenv("TURN_USERNAME", raising=False)
    monkeypatch.delenv("TURN_CREDENTIAL", raising=False)

    app = create_app()
    with caplog.at_level(logging.DEBUG):
        with TestClient(app) as client:
            assert client.get("/ice-servers").status_code == 200

            create_resp = client.post(
                "/rooms", json={"design": {"caption": "CANARY_CAPTION_XYZ"}}
            )
            assert create_resp.status_code == 201
            room_id = create_resp.json()["room_id"]
            host_sid = create_resp.json()["session_id"]

            join_resp = client.post(f"/rooms/{room_id}/join")
            assert join_resp.status_code == 200
            guest_sid = join_resp.json()["session_id"]

            wrong_sid = "CANARY_INVALID_SID_777"
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={wrong_sid}"
            ) as bad_ws:
                assert bad_ws.receive_json()["code"] == "room_full"

            with client.websocket_connect(
                f"/ws/{room_id}?role=host&session_id={host_sid}"
            ) as host_ws:
                _ = host_ws.receive_json()
                with client.websocket_connect(
                    f"/ws/{room_id}?role=guest&session_id={guest_sid}"
                ) as guest_ws:
                    _ = guest_ws.receive_json()
                    _ = host_ws.receive_json()

                    host_ws.send_json({"type": "clock_sync_ping", "client_sent_at": 100})
                    _ = host_ws.receive_json()

                    host_ws.send_json({"type": "participant_ready"})
                    _ = guest_ws.receive_json()
                    guest_ws.send_json({"type": "participant_ready"})
                    _ = host_ws.receive_json()

                    host_ws.send_json(
                        {"type": "offer", "sdp": "v=0\r\no=CANARY_SDP_OFFER"}
                    )
                    _ = guest_ws.receive_json()
                    guest_ws.send_json(
                        {"type": "answer", "sdp": "v=0\r\no=CANARY_SDP_ANSWER"}
                    )
                    _ = host_ws.receive_json()
                    host_ws.send_json(
                        {
                            "type": "ice_candidate",
                            "candidate": "candidate:1 CANARY_ICE_CANDIDATE",
                        }
                    )
                    _ = guest_ws.receive_json()

                    host_ws.send_json(
                        {
                            "type": "design_updated",
                            "design": {"caption": "CANARY_UPDATED_CAPTION"},
                        }
                    )
                    _ = host_ws.receive_json()
                    _ = guest_ws.receive_json()

                    for shot_num in (1, 2, 3):
                        host_ws.send_json({"type": "capture_request"})
                        _ = host_ws.receive_json()
                        _ = guest_ws.receive_json()
                        host_ws.send_json(
                            {"type": "capture_complete", "capture_number": shot_num}
                        )
                        guest_ws.send_json(
                            {"type": "capture_complete", "capture_number": shot_num}
                        )
                        _ = host_ws.receive_json()
                        _ = guest_ws.receive_json()

                    host_ws.send_json({"type": "retake_request"})
                    _ = host_ws.receive_json()
                    _ = guest_ws.receive_json()

                    host_ws.send_json(
                        {
                            "type": "offer",
                            "sdp": "v=0",
                            "meta": {"data:image/jpeg;base64,CANARY_PHOTO_KEY": 1},
                        }
                    )
                    assert host_ws.receive_json()["code"] == "photo_payload_rejected"

                    host_ws.send_json(
                        {
                            "type": "offer",
                            "image": "data:image/png;base64,CANARY_PHOTO_B64",
                        }
                    )
                    assert host_ws.receive_json()["code"] == "photo_payload_rejected"

                    oversized = (
                        '{"type":"clock_sync_ping","client_sent_at":1,"pad":"'
                        + ("CANARY_OVERSIZED_PAD" * 4000)
                        + '"}'
                    )
                    host_ws.send_text(oversized)
                    assert host_ws.receive_json()["code"] == "payload_too_large"
                    try:
                        host_ws.receive_json()
                    except WebSocketDisconnect:
                        pass

                with client.websocket_connect(
                    f"/ws/{room_id}?role=host&session_id={host_sid}"
                ) as host_ws2:
                    _ = host_ws2.receive_json()
                    host_ws2.send_bytes(b"\xff\xd8\xffCANARY_BIN_MARKER")
                    assert host_ws2.receive_json()["code"] == "binary_not_allowed"
                    try:
                        host_ws2.receive_json()
                    except WebSocketDisconnect:
                        pass

    logged_messages = "\n".join(rec.getMessage() for rec in caplog.records)
    canaries = [
        host_sid,
        guest_sid,
        wrong_sid,
        turn_secret,
        "CANARY_SDP_OFFER",
        "CANARY_SDP_ANSWER",
        "CANARY_ICE_CANDIDATE",
        "CANARY_CAPTION_XYZ",
        "CANARY_UPDATED_CAPTION",
        "CANARY_PHOTO_B64",
        "CANARY_PHOTO_KEY",
        "CANARY_OVERSIZED_PAD",
        "CANARY_BIN_MARKER",
        "data:image/",
    ]
    for canary in canaries:
        assert canary not in caplog.text, f"Sensitive canary leaked in caplog.text: {canary}"
        assert canary not in logged_messages, f"Sensitive canary leaked in log records: {canary}"


def test_retake_request_after_completed_reconnect() -> None:
    app = create_app(reconnect_grace_seconds=5.0)
    with TestClient(app) as client:
        room_id, host_sid, guest_sid = _setup_room(client)
        with client.websocket_connect(
            f"/ws/{room_id}?role=host&session_id={host_sid}"
        ) as host_ws:
            _ = host_ws.receive_json()
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws1:
                _ = guest_ws1.receive_json()
                _ = host_ws.receive_json()

                host_ws.send_json({"type": "participant_ready"})
                _ = guest_ws1.receive_json()
                guest_ws1.send_json({"type": "participant_ready"})
                _ = host_ws.receive_json()

                # Complete all 3 shots -> status == "completed"
                for shot_num in (1, 2, 3):
                    host_ws.send_json({"type": "capture_request"})
                    assert host_ws.receive_json()["capture_number"] == shot_num
                    assert guest_ws1.receive_json()["capture_number"] == shot_num
                    host_ws.send_json(
                        {"type": "capture_complete", "capture_number": shot_num}
                    )
                    guest_ws1.send_json(
                        {"type": "capture_complete", "capture_number": shot_num}
                    )
                    done_h = host_ws.receive_json()
                    done_g = guest_ws1.receive_json()
                    assert done_h["capture_count"] == shot_num
                    assert done_g == done_h
                assert client.get(f"/rooms/{room_id}").json()["status"] == "completed"

            # Guest disconnects during COMPLETED -> host sees participant_disconnected, room stays completed
            disc = host_ws.receive_json()
            assert disc["type"] == "participant_disconnected"
            assert disc["role"] == "guest"
            assert disc["capture_aborted"] is False
            assert disc["status"] == "completed"

            # Guest reconnects during COMPLETED (guest.ready resets to False; host.ready stays True)
            with client.websocket_connect(
                f"/ws/{room_id}?role=guest&session_id={guest_sid}"
            ) as guest_ws2:
                j_guest = guest_ws2.receive_json()
                j_host = host_ws.receive_json()
                assert j_guest["type"] == "participant_joined"
                assert j_guest["status"] == "completed"
                assert j_host["type"] == "participant_joined"
                assert j_host["status"] == "completed"

                # retake_request while reconnected peer is not yet ready -> status == "connecting"
                host_ws.send_json({"type": "retake_request"})
                ret_h = host_ws.receive_json()
                ret_g = guest_ws2.receive_json()
                assert ret_h == {
                    "type": "retake_request",
                    "status": "connecting",
                    "capture_count": 0,
                    "capture_status": "idle",
                    "requested_by": "host",
                }
                assert ret_g == ret_h

                # capture_request before reconnected guest sends participant_ready -> room_not_ready
                host_ws.send_json({"type": "capture_request"})
                err = host_ws.receive_json()
                assert err["type"] == "error"
                assert err["code"] == "room_not_ready"

                # Reconnected guest marks ready -> transitions connecting -> ready
                guest_ws2.send_json({"type": "participant_ready"})
                ready_h = host_ws.receive_json()
                assert ready_h == {
                    "type": "participant_ready",
                    "role": "guest",
                    "status": "ready",
                }

                # Shot 1 can now be scheduled and completed cleanly
                host_ws.send_json({"type": "capture_request"})
                sched_h = host_ws.receive_json()
                sched_g = guest_ws2.receive_json()
                assert sched_h["type"] == "capture_scheduled"
                assert sched_h["capture_number"] == 1
                assert sched_g == sched_h

                host_ws.send_json({"type": "capture_complete", "capture_number": 1})
                guest_ws2.send_json({"type": "capture_complete", "capture_number": 1})
                c1_h = host_ws.receive_json()
                c1_g = guest_ws2.receive_json()
                assert c1_h == {
                    "type": "capture_complete",
                    "capture_number": 1,
                    "capture_count": 1,
                    "status": "ready",
                }
                assert c1_g == c1_h
