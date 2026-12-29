"""Tier 2 Boundary & Negative E2E Tests for Feature F2: REST Room Lifecycle & 2-Person Cap."""

from __future__ import annotations

import re

import pytest


@pytest.mark.tier2
def test_f02_third_user_join_rejected_409_room_full(asgi_client) -> None:
    """T2-F2-01: Third participant join returns 409 Conflict with room_full detail/code."""
    created = asgi_client.post("/rooms").json()
    room_id = created["room_id"]

    join_guest = asgi_client.post(f"/rooms/{room_id}/join", json={})
    assert join_guest.status_code == 200

    join_third = asgi_client.post(f"/rooms/{room_id}/join", json={})
    assert join_third.status_code == 409, f"Expected 409 Conflict, got {join_third.status_code}: {join_third.text}"
    body = join_third.json()
    assert body.get("detail") == "room_full" or body.get("code") == "room_full", (
        f"Expected room_full error payload, got: {body}"
    )

    room = asgi_client.get(f"/rooms/{room_id}").json()
    assert room["occupancy"] == 2
    assert room["max_participants"] == 2


@pytest.mark.tier2
def test_f02_missing_room_get_and_join_return_404(asgi_client) -> None:
    """T2-F2-02: GET /rooms/{id} and POST /rooms/{id}/join return 404 for unknown room_id."""
    get_resp = asgi_client.get("/rooms/MISSING99")
    assert get_resp.status_code == 404, f"Expected 404, got {get_resp.status_code}: {get_resp.text}"
    assert "room_not_found" in get_resp.text or "not found" in get_resp.text.lower()

    join_resp = asgi_client.post("/rooms/MISSING99/join", json={})
    assert join_resp.status_code == 404, f"Expected 404, got {join_resp.status_code}: {join_resp.text}"


@pytest.mark.tier2
def test_f02_invalid_design_enums_return_422(asgi_client) -> None:
    """T2-F2-03: POST /rooms rejects invalid theme, format, or visual styling values with 422."""
    invalid_payloads = [
        {"design": {"website_theme": "neon"}},
        {"design": {"photostrip_format": "panorama"}},
        {"design": {"visual_styling": "glitch"}},
    ]
    for payload in invalid_payloads:
        resp = asgi_client.post("/rooms", json=payload)
        assert resp.status_code == 422, (
            f"Expected 422 for invalid payload {payload}, got {resp.status_code}: {resp.text}"
        )


@pytest.mark.tier2
def test_f02_caption_boundary_60_vs_61_chars(asgi_client) -> None:
    """T2-F2-04: Caption length 60 succeeds (201), while length 61 is rejected (422)."""
    caption_60 = "A" * 60
    ok_resp = asgi_client.post("/rooms", json={"design": {"caption": caption_60}})
    assert ok_resp.status_code == 201, f"60-char caption should succeed, got {ok_resp.status_code}: {ok_resp.text}"
    assert ok_resp.json()["design"]["caption"] == caption_60

    caption_61 = "A" * 61
    bad_resp = asgi_client.post("/rooms", json={"design": {"caption": caption_61}})
    assert bad_resp.status_code == 422, f"61-char caption must fail 422, got {bad_resp.status_code}: {bad_resp.text}"


@pytest.mark.tier2
def test_f02_malformed_json_body_returns_422(asgi_client) -> None:
    """T2-F2-05: Malformed JSON bodies on POST /rooms and POST /rooms/{id}/join return 422."""
    bad_create = asgi_client.post(
        "/rooms",
        content=b"{bad",
        headers={"Content-Type": "application/json"},
    )
    assert bad_create.status_code == 422, f"Expected 422 on malformed JSON, got {bad_create.status_code}"

    room_id = asgi_client.post("/rooms").json()["room_id"]
    bad_join = asgi_client.post(
        f"/rooms/{room_id}/join",
        content=b"{bad",
        headers={"Content-Type": "application/json"},
    )
    assert bad_join.status_code == 422, f"Expected 422 on malformed JSON join, got {bad_join.status_code}"


@pytest.mark.tier2
def test_f02_room_id_entropy_uniqueness_and_url_safety(asgi_client) -> None:
    """T2-F2-06: 50 consecutive POST /rooms calls yield unique, URL-safe, non-sequential >=6-char IDs."""
    room_ids: list[str] = []
    for _ in range(50):
        resp = asgi_client.post("/rooms")
        assert resp.status_code == 201
        rid = resp.json()["room_id"]
        assert re.fullmatch(r"[A-Za-z0-9_-]{6,}", rid), f"Unsafe or too-short room_id: {rid!r}"
        room_ids.append(rid)

    assert len(set(room_ids)) == 50, f"Duplicate room_ids generated: {len(set(room_ids))}/50"
    assert room_ids != sorted(room_ids), "room_id values appear sequential/predictable"


@pytest.mark.tier2
def test_f02_special_char_and_whitespace_room_id_404(asgi_client) -> None:
    """T2-F2-07: Unusual/short/special-character room_ids return 404 cleanly without 500."""
    for probe in ("..%2F..", "!@#$%", "a", "   "):
        resp = asgi_client.get(f"/rooms/{probe}")
        assert resp.status_code in {400, 404}, (
            f"Probe /rooms/{probe!r} returned unexpected {resp.status_code}: {resp.text}"
        )
