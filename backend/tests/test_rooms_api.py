from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import itertools
import time

from fastapi.testclient import TestClient
import httpx

from app.main import create_app
from app.models.room import PhotostripFormat, VisualStyling, WebsiteTheme


def test_health_ok() -> None:
    app = create_app()
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok"}


def test_ice_servers_default_stun(monkeypatch) -> None:
    monkeypatch.delenv("NEXT_PUBLIC_STUN_URLS", raising=False)
    monkeypatch.delenv("TURN_URLS", raising=False)
    monkeypatch.delenv("TURN_USERNAME", raising=False)
    monkeypatch.delenv("TURN_CREDENTIAL", raising=False)
    monkeypatch.delenv("TURN_SECRET", raising=False)

    app = create_app()
    with TestClient(app) as client:
        resp = client.get("/ice-servers")
        assert resp.status_code == 200
        data = resp.json()
        assert data == {
            "ice_servers": [
                {
                    "urls": "stun:stun.l.google.com:19302",
                    "username": None,
                    "credential": None,
                }
            ]
        }


def test_ice_servers_static_turn(monkeypatch) -> None:
    monkeypatch.setenv("TURN_URLS", "turn:turn.example.com:3478,turns:turn.example.com:5349")
    monkeypatch.setenv("TURN_USERNAME", "static-user")
    monkeypatch.setenv("TURN_CREDENTIAL", "static-pass")
    monkeypatch.delenv("TURN_SECRET", raising=False)

    app = create_app()
    with TestClient(app) as client:
        resp = client.get("/ice-servers")
        assert resp.status_code == 200
        servers = resp.json()["ice_servers"]
        assert len(servers) == 2
        assert servers[0]["urls"] == "stun:stun.l.google.com:19302"
        assert servers[1] == {
            "urls": ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
            "username": "static-user",
            "credential": "static-pass",
        }


def test_ice_servers_hmac_turn_no_secret_leak(monkeypatch) -> None:
    secret = "super-secret-coturn-key-never-leak"
    monkeypatch.setenv("TURN_URLS", "turn:turn.example.com:3478")
    monkeypatch.setenv("TURN_SECRET", secret)
    monkeypatch.delenv("TURN_USERNAME", raising=False)
    monkeypatch.delenv("TURN_CREDENTIAL", raising=False)

    app = create_app()
    with TestClient(app) as client:
        resp = client.get("/ice-servers")
        assert resp.status_code == 200
        assert secret not in resp.text
        for h_val in resp.headers.values():
            assert secret not in h_val

        servers = resp.json()["ice_servers"]
        assert len(servers) == 2
        turn = servers[1]
        assert turn["urls"] == "turn:turn.example.com:3478"
        username = turn["username"]
        assert ":" in username
        expiry_str, tag = username.split(":", 1)
        assert int(expiry_str) > int(time.time())
        assert tag == "dualbooth"

        expected_digest = hmac.new(
            secret.encode("utf-8"),
            username.encode("utf-8"),
            hashlib.sha1,
        ).digest()
        expected_cred = base64.b64encode(expected_digest).decode("ascii")
        assert turn["credential"] == expected_cred


def test_create_room_defaults_and_custom_design(monkeypatch) -> None:
    monkeypatch.setenv("PUBLIC_FRONTEND_URL", "https://dualbooth.example.com/")
    app = create_app()
    with TestClient(app) as client:
        # Empty body POST succeeds with defaults
        resp = client.post("/rooms")
        assert resp.status_code == 201
        data = resp.json()
        assert len(data["room_id"]) >= 6
        assert data["invite_url"] == f"https://dualbooth.example.com/join/{data['room_id']}"
        assert data["status"] == "created"
        assert data["role"] == "host"
        assert len(data["session_id"]) >= 16
        assert data["expires_at"] > data["created_at"]
        assert data["design"] == {
            "website_theme": "darkroom",
            "photostrip_format": "classic",
            "visual_styling": "subtle_elegant",
            "caption": "",
        }

        # Custom partial design + null caption coercion
        resp_custom = client.post(
            "/rooms",
            json={
                "design": {
                    "website_theme": "y2k",
                    "photostrip_format": "polaroid",
                    "visual_styling": "playful_animated",
                    "caption": None,
                }
            },
        )
        assert resp_custom.status_code == 201
        assert resp_custom.json()["design"] == {
            "website_theme": "y2k",
            "photostrip_format": "polaroid",
            "visual_styling": "playful_animated",
            "caption": "",
        }

        # Invalid theme -> 422
        resp_bad_theme = client.post(
            "/rooms", json={"design": {"website_theme": "invalid_theme"}}
        )
        assert resp_bad_theme.status_code == 422

        # Caption > 60 chars -> 422
        resp_long_caption = client.post(
            "/rooms", json={"design": {"caption": "x" * 61}}
        )
        assert resp_long_caption.status_code == 422


def test_create_room_unique_ids() -> None:
    app = create_app()
    room_ids: set[str] = set()
    session_ids: set[str] = set()
    with TestClient(app) as client:
        for _ in range(10):
            resp = client.post("/rooms")
            assert resp.status_code == 201
            payload = resp.json()
            room_ids.add(payload["room_id"])
            session_ids.add(payload["session_id"])
    assert len(room_ids) == 10
    assert len(session_ids) == 10


def test_get_room_200_404_410() -> None:
    now_holder = [1_796_270_000_000]
    app = create_app(room_ttl_seconds=10.0, clock_ms=lambda: now_holder[0])
    with TestClient(app) as client:
        created = client.post("/rooms").json()
        room_id = created["room_id"]

        resp = client.get(f"/rooms/{room_id}")
        assert resp.status_code == 200
        detail = resp.json()
        assert detail["room_id"] == room_id
        assert detail["status"] == "created"
        assert detail["occupancy"] == 1
        assert detail["max_participants"] == 2
        assert detail["participants"] == {"host": True, "guest": False}
        assert "session_id" not in resp.text

        # Passive GET must not extend expires_at
        now_holder[0] += 5000
        resp2 = client.get(f"/rooms/{room_id}")
        assert resp2.status_code == 200
        assert resp2.json()["expires_at"] == created["expires_at"]

        # Unknown room -> 404
        missing = client.get("/rooms/NOPE1234")
        assert missing.status_code == 404
        assert missing.json()["code"] == "room_not_found"

        # Advance clock past expires_at -> 410 room_expired
        now_holder[0] = created["expires_at"]
        expired = client.get(f"/rooms/{room_id}")
        assert expired.status_code == 410
        assert expired.json()["code"] == "room_expired"


def test_join_room_and_third_user_409_room_full() -> None:
    app = create_app()
    with TestClient(app) as client:
        created = client.post("/rooms").json()
        room_id = created["room_id"]

        join_resp = client.post(f"/rooms/{room_id}/join")
        assert join_resp.status_code == 200
        join_data = join_resp.json()
        assert join_data["role"] == "guest"
        assert join_data["status"] == "connecting"
        assert join_data["session_id"] != created["session_id"]

        detail = client.get(f"/rooms/{room_id}").json()
        assert detail["occupancy"] == 2
        assert detail["participants"] == {"host": True, "guest": True}

        # 3rd user rejected with 409 room_full
        third = client.post(f"/rooms/{room_id}/join")
        assert third.status_code == 409
        assert third.json() == {"detail": "room_full", "code": "room_full"}


def test_join_room_session_id_slot_reclaim() -> None:
    app = create_app()
    with TestClient(app) as client:
        host_data = client.post("/rooms").json()
        room_id = host_data["room_id"]
        guest_data = client.post(f"/rooms/{room_id}/join").json()

        # Reclaim host slot at 2/2 occupancy
        reclaim_host = client.post(
            f"/rooms/{room_id}/join", json={"session_id": host_data["session_id"]}
        )
        assert reclaim_host.status_code == 200
        assert reclaim_host.json()["role"] == "host"
        assert reclaim_host.json()["session_id"] == host_data["session_id"]

        # Reclaim guest slot at 2/2 occupancy
        reclaim_guest = client.post(
            f"/rooms/{room_id}/join", json={"session_id": guest_data["session_id"]}
        )
        assert reclaim_guest.status_code == 200
        assert reclaim_guest.json()["role"] == "guest"
        assert reclaim_guest.json()["session_id"] == guest_data["session_id"]


def test_join_room_404_and_410() -> None:
    now_holder = [1_796_270_000_000]
    app = create_app(room_ttl_seconds=5.0, clock_ms=lambda: now_holder[0])
    with TestClient(app) as client:
        missing = client.post("/rooms/UNKNOWN1/join")
        assert missing.status_code == 404
        assert missing.json()["code"] == "room_not_found"

        created = client.post("/rooms").json()
        room_id = created["room_id"]
        now_holder[0] += 5000

        expired = client.post(f"/rooms/{room_id}/join")
        assert expired.status_code == 410
        assert expired.json()["code"] == "room_expired"


def test_ttl_cleanup_sweep_expires_rooms() -> None:
    now_holder = [1_796_270_000_000]
    app = create_app(
        room_ttl_seconds=10.0,
        sweep_interval_seconds=60.0,
        clock_ms=lambda: now_holder[0],
    )
    with TestClient(app) as client:
        created = client.post("/rooms").json()
        room_id = created["room_id"]
        assert client.get(f"/rooms/{room_id}").status_code == 200

        now_holder[0] += 10_000

    expired_ids = asyncio.run(app.state.room_manager.sweep_expired_rooms())
    assert room_id in expired_ids

    with TestClient(app) as client:
        resp = client.get(f"/rooms/{room_id}")
        assert resp.status_code == 410
        assert resp.json()["code"] == "room_expired"


def test_background_ttl_sweep_task() -> None:
    app = create_app(room_ttl_seconds=0.1, sweep_interval_seconds=0.05)
    with TestClient(app) as client:
        created = client.post("/rooms").json()
        room_id = created["room_id"]
        time.sleep(0.25)

        resp = client.get(f"/rooms/{room_id}")
        assert resp.status_code == 410
        assert resp.json()["code"] == "room_expired"


def test_create_room_all_64_design_combos_and_caption_boundaries() -> None:
    app = create_app()
    with TestClient(app) as client:
        # Partial design JSON keeps defaults for unspecified fields
        partial_resp = client.post(
            "/rooms", json={"design": {"website_theme": "minimal"}}
        )
        assert partial_resp.status_code == 201
        assert partial_resp.json()["design"] == {
            "website_theme": "minimal",
            "photostrip_format": "classic",
            "visual_styling": "subtle_elegant",
            "caption": "",
        }

        # All 4 x 4 x 4 = 64 combinations round-trip cleanly
        combos = list(
            itertools.product(WebsiteTheme, PhotostripFormat, VisualStyling)
        )
        assert len(combos) == 64
        for theme, fmt, style in combos:
            design_payload = {
                "website_theme": theme.value,
                "photostrip_format": fmt.value,
                "visual_styling": style.value,
                "caption": "",
            }
            created = client.post("/rooms", json={"design": design_payload})
            assert created.status_code == 201
            body = created.json()
            assert body["design"] == design_payload
            fetched = client.get(f"/rooms/{body['room_id']}")
            assert fetched.status_code == 200
            assert fetched.json()["design"] == design_payload

        # Caption boundaries: 60 ASCII, 60 Unicode, None -> ""
        ascii_60 = "a" * 60
        r_ascii = client.post("/rooms", json={"design": {"caption": ascii_60}})
        assert r_ascii.status_code == 201
        assert r_ascii.json()["design"]["caption"] == ascii_60

        unicode_60 = ("✨" * 30) + ("가" * 30)
        assert len(unicode_60) == 60
        r_uni = client.post("/rooms", json={"design": {"caption": unicode_60}})
        assert r_uni.status_code == 201
        assert r_uni.json()["design"]["caption"] == unicode_60

        r_none = client.post("/rooms", json={"design": {"caption": None}})
        assert r_none.status_code == 201
        assert r_none.json()["design"]["caption"] == ""

        # Reject 61-char caption and null website_theme
        r_61 = client.post("/rooms", json={"design": {"caption": "a" * 61}})
        assert r_61.status_code == 422

        r_null_theme = client.post(
            "/rooms", json={"design": {"website_theme": None}}
        )
        assert r_null_theme.status_code == 422


def test_concurrent_join_race_strictly_one_succeeds() -> None:
    app = create_app()

    async def _run_race() -> None:
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as ac:
                create_resp = await ac.post("/rooms")
                assert create_resp.status_code == 201
                host_data = create_resp.json()
                room_id = host_data["room_id"]

                responses = await asyncio.gather(
                    *[ac.post(f"/rooms/{room_id}/join") for _ in range(25)]
                )
                ok = [r for r in responses if r.status_code == 200]
                conflicts = [r for r in responses if r.status_code == 409]
                assert len(ok) == 1
                assert len(conflicts) == 24
                guest_data = ok[0].json()
                assert guest_data["role"] == "guest"
                for r in conflicts:
                    assert r.json() == {"detail": "room_full", "code": "room_full"}

                detail = (await ac.get(f"/rooms/{room_id}")).json()
                assert detail["occupancy"] == 2
                assert detail["participants"] == {"host": True, "guest": True}

                reclaim = await ac.post(
                    f"/rooms/{room_id}/join",
                    json={"session_id": guest_data["session_id"]},
                )
                assert reclaim.status_code == 200
                assert reclaim.json()["role"] == "guest"
                assert reclaim.json()["session_id"] == guest_data["session_id"]

    asyncio.run(_run_race())
