from __future__ import annotations

import asyncio
from dataclasses import dataclass
import os
import secrets
import time
from typing import Any, Callable, Optional

from fastapi import WebSocket

from app.models.room import ParticipantRole, ParticipantSlot

ROOM_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
DEFAULT_RECONNECT_GRACE_SECONDS = 45.0


@dataclass
class ConnectionEntry:
    conn_id: str
    role: ParticipantRole
    session_id: str
    websocket: WebSocket
    send_lock: asyncio.Lock


class SessionManager:
    def __init__(
        self,
        reconnect_grace_seconds: Optional[float] = None,
        clock_ms: Optional[Callable[[], int]] = None,
    ) -> None:
        if reconnect_grace_seconds is None:
            raw = os.getenv(
                "RECONNECT_GRACE_SECONDS", str(DEFAULT_RECONNECT_GRACE_SECONDS)
            )
            grace = float(raw)
        else:
            grace = float(reconnect_grace_seconds)

        if grace <= 0:
            raise ValueError("reconnect_grace_seconds must be positive")

        self.reconnect_grace_seconds = grace
        self.grace_ms = max(1, int(round(grace * 1000)))
        self._clock_ms: Callable[[], int] = (
            clock_ms if clock_ms is not None else lambda: int(time.time() * 1000)
        )

    def now_ms(self) -> int:
        return int(self._clock_ms())

    @staticmethod
    def generate_room_id(length: int = 8) -> str:
        return "".join(secrets.choice(ROOM_ID_ALPHABET) for _ in range(length))

    @staticmethod
    def generate_session_id() -> str:
        return secrets.token_urlsafe(24)

    @staticmethod
    def verify_session_id(expected: str, provided: Optional[str]) -> bool:
        if not expected or not provided:
            return False
        return secrets.compare_digest(expected, provided)

    def create_slot(
        self,
        role: ParticipantRole,
        now: Optional[int] = None,
    ) -> ParticipantSlot:
        current = self.now_ms() if now is None else now
        return ParticipantSlot(
            role=role,
            session_id=self.generate_session_id(),
            connected=False,
            ready=False,
            joined_at=current,
            last_seen_at=current,
            disconnected_at=None,
            grace_expires_at=None,
        )

    def mark_connected(
        self,
        slot: ParticipantSlot,
        now: Optional[int] = None,
    ) -> None:
        current = self.now_ms() if now is None else now
        slot.connected = True
        slot.ready = False
        slot.disconnected_at = None
        slot.grace_expires_at = None
        slot.last_seen_at = current

    def mark_disconnected(
        self,
        slot: ParticipantSlot,
        now: Optional[int] = None,
    ) -> int:
        current = self.now_ms() if now is None else now
        slot.connected = False
        slot.ready = False
        slot.disconnected_at = current
        slot.grace_expires_at = current + self.grace_ms
        slot.last_seen_at = current
        return slot.grace_expires_at

    def is_grace_expired(
        self,
        slot: Optional[ParticipantSlot],
        now: int,
    ) -> bool:
        return (
            slot is not None
            and not slot.connected
            and slot.disconnected_at is not None
            and (now - slot.disconnected_at) >= self.grace_ms
        )

    @staticmethod
    async def send_json(entry: ConnectionEntry, payload: dict[str, Any]) -> bool:
        async with entry.send_lock:
            try:
                await entry.websocket.send_json(payload)
                return True
            except Exception:
                return False

    @staticmethod
    async def close_ws(
        websocket: WebSocket,
        code: int,
        reason: str,
        send_lock: Optional[asyncio.Lock] = None,
    ) -> None:
        try:
            if send_lock is not None:
                async with send_lock:
                    await websocket.close(code=code, reason=reason)
            else:
                await websocket.close(code=code, reason=reason)
        except Exception:
            pass
