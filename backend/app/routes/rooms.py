from __future__ import annotations

import base64
import hashlib
import hmac
import os
import time
from typing import Optional

from fastapi import APIRouter, Body, Request

from app.models.room import (
    CreateRoomRequest,
    CreateRoomResponse,
    HealthResponse,
    IceServerEntry,
    IceServersResponse,
    JoinRoomRequest,
    JoinRoomResponse,
    ParticipantPresence,
    ParticipantRole,
    RoomDetailResponse,
)
from app.services.room_manager import RoomManager

router = APIRouter()

DEFAULT_STUN_URL = "stun:stun.l.google.com:19302"
DEFAULT_FRONTEND_URL = "http://localhost:3000"
DEFAULT_TURN_TTL_SECONDS = 3600


def _get_room_manager(request: Request) -> RoomManager:
    return request.app.state.room_manager


def _parse_csv_env(name: str) -> list[str]:
    raw = os.getenv(name, "")
    return [part.strip() for part in raw.split(",") if part.strip()]


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    return HealthResponse(status="ok")


@router.get("/ice-servers", response_model=IceServersResponse)
async def get_ice_servers() -> IceServersResponse:
    stun_urls = _parse_csv_env("NEXT_PUBLIC_STUN_URLS")
    if not stun_urls:
        stun_value: str | list[str] = DEFAULT_STUN_URL
    elif len(stun_urls) == 1:
        stun_value = stun_urls[0]
    else:
        stun_value = stun_urls

    servers: list[IceServerEntry] = [IceServerEntry(urls=stun_value)]

    turn_urls = _parse_csv_env("TURN_URLS")
    if turn_urls:
        turn_urls_value: str | list[str] = (
            turn_urls[0] if len(turn_urls) == 1 else turn_urls
        )
        turn_secret = os.getenv("TURN_SECRET", "").strip()
        turn_username = os.getenv("TURN_USERNAME", "").strip()
        turn_credential = os.getenv("TURN_CREDENTIAL", "").strip()

        if turn_secret:
            ttl = int(os.getenv("TURN_TTL_SECONDS", str(DEFAULT_TURN_TTL_SECONDS)))
            expiry = int(time.time()) + ttl
            username = f"{expiry}:dualbooth"
            digest = hmac.new(
                turn_secret.encode("utf-8"),
                username.encode("utf-8"),
                hashlib.sha1,
            ).digest()
            credential = base64.b64encode(digest).decode("ascii")
            servers.append(
                IceServerEntry(
                    urls=turn_urls_value,
                    username=username,
                    credential=credential,
                )
            )
        elif turn_username and turn_credential:
            servers.append(
                IceServerEntry(
                    urls=turn_urls_value,
                    username=turn_username,
                    credential=turn_credential,
                )
            )
        else:
            servers.append(IceServerEntry(urls=turn_urls_value))

    return IceServersResponse(ice_servers=servers)


@router.post("/rooms", status_code=201, response_model=CreateRoomResponse)
async def create_room(
    request: Request,
    body: Optional[CreateRoomRequest] = Body(default=None),
) -> CreateRoomResponse:
    room_manager = _get_room_manager(request)
    design = body.design if body is not None else None
    room, host_slot = await room_manager.create_room(design=design)

    frontend_base = (
        os.getenv("PUBLIC_FRONTEND_URL", DEFAULT_FRONTEND_URL).strip().rstrip("/")
        or DEFAULT_FRONTEND_URL
    )
    invite_url = f"{frontend_base}/join/{room.room_id}"

    return CreateRoomResponse(
        room_id=room.room_id,
        invite_url=invite_url,
        status=room.status,
        role=ParticipantRole.HOST,
        session_id=host_slot.session_id,
        design=room.design,
        created_at=room.created_at,
        expires_at=room.expires_at,
    )


@router.get("/rooms/{room_id}", response_model=RoomDetailResponse)
async def get_room(room_id: str, request: Request) -> RoomDetailResponse:
    room_manager = _get_room_manager(request)
    room = await room_manager.get_room(room_id)

    # REST participants reflects claimed slot occupancy (matching occupancy count).
    host_present = room.participants[ParticipantRole.HOST] is not None
    guest_present = room.participants[ParticipantRole.GUEST] is not None
    occupancy = int(host_present) + int(guest_present)

    return RoomDetailResponse(
        room_id=room.room_id,
        status=room.status,
        occupancy=occupancy,
        max_participants=2,
        participants=ParticipantPresence(host=host_present, guest=guest_present),
        design=room.design,
        capture_count=room.capture_count,
        capture_status=room.capture_status,
        created_at=room.created_at,
        expires_at=room.expires_at,
    )


@router.post("/rooms/{room_id}/join", response_model=JoinRoomResponse)
async def join_room(
    room_id: str,
    request: Request,
    body: Optional[JoinRoomRequest] = Body(default=None),
) -> JoinRoomResponse:
    room_manager = _get_room_manager(request)
    session_id = body.session_id if body is not None else None
    room, slot = await room_manager.join_room(room_id, session_id=session_id)

    return JoinRoomResponse(
        room_id=room.room_id,
        role=slot.role,
        session_id=slot.session_id,
        status=room.status,
        design=room.design,
        capture_count=room.capture_count,
        expires_at=room.expires_at,
    )
