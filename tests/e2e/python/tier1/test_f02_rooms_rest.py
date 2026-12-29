"""Tier 1 Happy-Path E2E Tests for Feature F2: REST Room Lifecycle & 2-Person Cap."""

from __future__ import annotations

import pytest

from helpers.backend_client import (
    DEFAULT_DESIGN,
    PHOTOSTRIP_FORMATS,
    VISUAL_STYLINGS,
    WEBSITE_THEMES,
)


@pytest.mark.tier1
def test_f02_create_room_default_design(asgi_client) -> None:
    """T1-F2-01: POST /rooms returns 201, unguessable room_id, host role, session_id, default design."""
    resp = asgi_client.post("/rooms", json={})
    assert resp.status_code == 201, f"Expected 201, got {resp.status_code}: {resp.text}"
    data = resp.json()

    assert isinstance(data.get("room_id"), str) and len(data["room_id"]) >= 6
    assert isinstance(data.get("invite_url"), str) and data["room_id"] in data["invite_url"]
    assert data.get("status") == "created"
    assert data.get("role") == "host"
    assert isinstance(data.get("session_id"), str) and len(data["session_id"]) >= 8
    assert data.get("design") == DEFAULT_DESIGN
    assert isinstance(data.get("created_at"), (int, float))
    assert isinstance(data.get("expires_at"), (int, float))
    assert data["expires_at"] > data["created_at"]


@pytest.mark.tier1
def test_f02_create_room_partial_design_override(asgi_client) -> None:
    """T1-F2-02: POST /rooms merges partial DesignConfig override with defaults."""
    resp = asgi_client.post(
        "/rooms",
        json={"design": {"website_theme": "y2k", "caption": "Besties"}},
    )
    assert resp.status_code == 201, f"Expected 201, got {resp.status_code}: {resp.text}"
    design = resp.json()["design"]
    assert design == {
        "website_theme": "y2k",
        "photostrip_format": "classic",
        "visual_styling": "subtle_elegant",
        "caption": "Besties",
    }


@pytest.mark.tier1
def test_f02_get_room_returns_expected_metadata(asgi_client) -> None:
    """T1-F2-03: GET /rooms/{room_id} returns occupancy, participants, design, capture state."""
    create_resp = asgi_client.post("/rooms")
    assert create_resp.status_code == 201
    created = create_resp.json()
    room_id = created["room_id"]

    get_resp = asgi_client.get(f"/rooms/{room_id}")
    assert get_resp.status_code == 200, f"Expected 200, got {get_resp.status_code}: {get_resp.text}"
    room = get_resp.json()

    assert room["room_id"] == room_id
    assert room["status"] == "created"
    assert isinstance(room["occupancy"], int) and 0 <= room["occupancy"] <= 2
    assert room["max_participants"] == 2
    assert isinstance(room["participants"], dict)
    assert set(room["participants"].keys()) == {"host", "guest"}
    assert isinstance(room["participants"]["host"], bool)
    assert room["participants"]["guest"] is False
    assert room["design"] == DEFAULT_DESIGN
    assert room["capture_count"] == 0
    assert room["capture_status"] == "idle"
    assert room["created_at"] == created["created_at"]
    assert room["expires_at"] == created["expires_at"]


@pytest.mark.tier1
def test_f02_guest_join_succeeds_and_reaches_cap(asgi_client) -> None:
    """T1-F2-04: POST /rooms/{room_id}/join assigns guest slot and brings occupancy to 2."""
    created = asgi_client.post("/rooms").json()
    room_id = created["room_id"]
    host_sid = created["session_id"]

    join_resp = asgi_client.post(f"/rooms/{room_id}/join", json={})
    assert join_resp.status_code == 200, f"Expected 200, got {join_resp.status_code}: {join_resp.text}"
    joined = join_resp.json()

    assert joined["room_id"] == room_id
    assert joined["role"] == "guest"
    assert isinstance(joined["session_id"], str) and joined["session_id"] != host_sid
    assert joined["design"] == DEFAULT_DESIGN
    assert joined["capture_count"] == 0
    assert joined["expires_at"] == created["expires_at"]

    room = asgi_client.get(f"/rooms/{room_id}").json()
    assert room["occupancy"] == 2
    assert room["participants"] == {"host": True, "guest": True}


@pytest.mark.tier1
def test_f02_ice_servers_returns_default_stun(asgi_client) -> None:
    """T1-F2-05: GET /ice-servers returns default Google STUN server."""
    resp = asgi_client.get("/ice-servers")
    assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text}"
    data = resp.json()
    ice_servers = data.get("ice_servers")
    assert isinstance(ice_servers, list) and len(ice_servers) >= 1

    urls_found: list[str] = []
    for entry in ice_servers:
        urls = entry.get("urls")
        if isinstance(urls, str):
            urls_found.append(urls)
        elif isinstance(urls, list):
            urls_found.extend(str(u) for u in urls)

    assert any("stun:stun.l.google.com:19302" in u for u in urls_found), (
        f"Expected stun:stun.l.google.com:19302 in ice_servers, got: {ice_servers}"
    )


@pytest.mark.tier1
def test_f02_create_room_all_valid_enum_values(asgi_client) -> None:
    """T1-F2-06: POST /rooms accepts every valid website_theme, photostrip_format, and visual_styling."""
    for idx in range(4):
        design = {
            "website_theme": WEBSITE_THEMES[idx],
            "photostrip_format": PHOTOSTRIP_FORMATS[idx],
            "visual_styling": VISUAL_STYLINGS[idx],
            "caption": f"Combo {idx + 1}",
        }
        resp = asgi_client.post("/rooms", json={"design": design})
        assert resp.status_code == 201, f"Failed on {design}: {resp.status_code} {resp.text}"
        assert resp.json()["design"] == design
