from __future__ import annotations

import asyncio
import logging
import math
import os
from typing import Any, Callable, Optional
import uuid
from weakref import WeakKeyDictionary

from fastapi import WebSocket
from pydantic import ValidationError

from app.models.room import (
    CaptureStatus,
    DesignConfig,
    ParticipantRole,
    ParticipantSlot,
    RoomState,
    RoomStatus,
)
from app.services.session_manager import ConnectionEntry, SessionManager

logger = logging.getLogger("dualbooth.rooms")

DEFAULT_ROOM_TTL_SECONDS = 3600.0
MIN_TOMBSTONE_TTL_MS = 3_600_000
CAPTURE_COUNTDOWN_LEAD_MS = 3500


class RoomError(Exception):
    def __init__(self, code: str, status_code: int, detail: Optional[str] = None) -> None:
        self.code = code
        self.status_code = status_code
        self.detail = detail or code
        super().__init__(self.detail)


class RoomNotFoundError(RoomError):
    def __init__(self, detail: str = "room_not_found") -> None:
        super().__init__(code="room_not_found", status_code=404, detail=detail)


class RoomExpiredError(RoomError):
    def __init__(self, detail: str = "room_expired") -> None:
        super().__init__(code="room_expired", status_code=410, detail=detail)


class RoomFullError(RoomError):
    def __init__(self, detail: str = "room_full") -> None:
        super().__init__(code="room_full", status_code=409, detail=detail)


class InvalidSessionError(RoomError):
    def __init__(self, detail: str = "invalid_session") -> None:
        super().__init__(code="invalid_session", status_code=403, detail=detail)


class InvalidStateError(RoomError):
    def __init__(self, code: str = "invalid_state", detail: Optional[str] = None) -> None:
        super().__init__(code=code, status_code=409, detail=detail or code)


def _sanitize_sdp_payload(raw: Any) -> tuple[bool, Any]:
    if isinstance(raw, str):
        return (True, raw) if raw else (False, None)
    if isinstance(raw, dict):
        sdp_str = raw.get("sdp")
        sdp_type = raw.get("type")
        if not isinstance(sdp_str, str) or not sdp_str:
            return False, None
        if (
            "type" in raw
            and sdp_type is not None
            and sdp_type not in ("offer", "answer", "pranswer", "rollback")
        ):
            return False, None
        projected: dict[str, Any] = {}
        if "type" in raw:
            projected["type"] = sdp_type
        projected["sdp"] = sdp_str
        return True, projected
    return False, None


def _sanitize_ice_dict(raw: dict[str, Any]) -> tuple[bool, dict[str, Any]]:
    allowed = ("candidate", "sdpMid", "sdpMLineIndex", "usernameFragment")
    if not any(key in raw for key in allowed):
        return False, {}
    projected: dict[str, Any] = {}
    if "candidate" in raw:
        val = raw["candidate"]
        if val is not None and not isinstance(val, str):
            return False, {}
        projected["candidate"] = val
    if "sdpMid" in raw:
        val = raw["sdpMid"]
        if val is not None and not isinstance(val, str):
            return False, {}
        projected["sdpMid"] = val
    if "sdpMLineIndex" in raw:
        val = raw["sdpMLineIndex"]
        if val is not None and (isinstance(val, bool) or not isinstance(val, int)):
            return False, {}
        projected["sdpMLineIndex"] = val
    if "usernameFragment" in raw:
        val = raw["usernameFragment"]
        if val is not None and not isinstance(val, str):
            return False, {}
        projected["usernameFragment"] = val
    return True, projected


class RoomManager:
    def __init__(
        self,
        room_ttl_seconds: Optional[float] = None,
        reconnect_grace_seconds: Optional[float] = None,
        clock_ms: Optional[Callable[[], int]] = None,
    ) -> None:
        if room_ttl_seconds is None:
            raw_ttl = os.getenv("ROOM_TTL_SECONDS", str(DEFAULT_ROOM_TTL_SECONDS))
            ttl = float(raw_ttl)
        else:
            ttl = float(room_ttl_seconds)

        if ttl <= 0:
            raise ValueError("room_ttl_seconds must be positive")

        self.room_ttl_seconds = ttl
        self.room_ttl_ms = max(1, int(round(ttl * 1000)))
        self.tombstone_ttl_ms = max(self.room_ttl_ms, MIN_TOMBSTONE_TTL_MS)

        self.session_manager = SessionManager(
            reconnect_grace_seconds=reconnect_grace_seconds,
            clock_ms=clock_ms,
        )

        self._rooms: dict[str, RoomState] = {}
        self._connections: dict[str, dict[ParticipantRole, ConnectionEntry]] = {}
        self._grace_tasks: dict[tuple[str, ParticipantRole], asyncio.Task[None]] = {}

        # Lazily bound per running event loop to avoid import-time lock creation
        # and cross-loop RuntimeError in tests mixing TestClient and asyncio.run().
        self._registry_locks: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
            WeakKeyDictionary()
        )
        self._room_locks: WeakKeyDictionary[
            asyncio.AbstractEventLoop, dict[str, asyncio.Lock]
        ] = WeakKeyDictionary()

    def _get_registry_lock(self) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        lock = self._registry_locks.get(loop)
        if lock is None:
            lock = asyncio.Lock()
            self._registry_locks[loop] = lock
        return lock

    def _get_room_lock(self, room_id: str) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        locks_map = self._room_locks.get(loop)
        if locks_map is None:
            locks_map = {}
            self._room_locks[loop] = locks_map
        lock = locks_map.get(room_id)
        if lock is None:
            lock = asyncio.Lock()
            locks_map[room_id] = lock
        return lock

    def _touch_activity_locked(self, room: RoomState, now: int) -> None:
        room.last_activity_at = now
        room.expires_at = now + self.room_ttl_ms

    def _cancel_grace_task_locked(self, room_id: str, role: ParticipantRole) -> None:
        task = self._grace_tasks.pop((room_id, role), None)
        if task is not None and not task.done():
            current = asyncio.current_task()
            if task is not current:
                task.cancel()

    def _cancel_all_room_grace_tasks_locked(self, room_id: str) -> None:
        for role in (ParticipantRole.HOST, ParticipantRole.GUEST):
            self._cancel_grace_task_locked(room_id, role)

    def _schedule_grace_task_locked(
        self,
        room_id: str,
        role: ParticipantRole,
        expected_grace_expires_at: int,
    ) -> None:
        self._cancel_grace_task_locked(room_id, role)
        task = asyncio.create_task(
            self._grace_timer_worker(room_id, role, expected_grace_expires_at)
        )
        self._grace_tasks[(room_id, role)] = task

    def _expire_room_locked(self, room: RoomState) -> list[ConnectionEntry]:
        room.status = RoomStatus.EXPIRED
        room.capture_status = CaptureStatus.IDLE
        room.active_capture_number = None
        room.active_capture_at = None
        room.capture_acks.clear()
        room.participants = {
            ParticipantRole.HOST: None,
            ParticipantRole.GUEST: None,
        }
        self._cancel_all_room_grace_tasks_locked(room.room_id)
        conns = self._connections.pop(room.room_id, {})
        return list(conns.values())

    def _evaluate_room_locked(
        self,
        room: RoomState,
        now: int,
    ) -> list[ConnectionEntry]:
        if room.status == RoomStatus.EXPIRED:
            return []

        if now >= room.expires_at:
            logger.info("room_expired_ttl room_id=%s", room.room_id)
            return self._expire_room_locked(room)

        host_slot = room.participants[ParticipantRole.HOST]
        guest_slot = room.participants[ParticipantRole.GUEST]

        if self.session_manager.is_grace_expired(host_slot, now):
            logger.info("room_expired_host_grace room_id=%s", room.room_id)
            return self._expire_room_locked(room)

        if self.session_manager.is_grace_expired(guest_slot, now):
            if host_slot is not None and host_slot.disconnected_at is not None and not host_slot.connected:
                logger.info("room_expired_both_disconnected room_id=%s", room.room_id)
                return self._expire_room_locked(room)

            room.participants[ParticipantRole.GUEST] = None
            room.capture_status = CaptureStatus.IDLE
            room.active_capture_number = None
            room.active_capture_at = None
            if room.capture_count == 3:
                room.status = RoomStatus.COMPLETED
            elif host_slot is not None and host_slot.connected:
                room.status = RoomStatus.WAITING
            else:
                room.status = RoomStatus.CREATED
            self._cancel_grace_task_locked(room.room_id, ParticipantRole.GUEST)
            logger.info(
                "guest_grace_expired room_id=%s status=%s",
                room.room_id,
                room.status.value,
            )

        return []

    @staticmethod
    async def _close_entries_with_expired(entries: list[ConnectionEntry]) -> None:
        if not entries:
            return
        payload = {
            "type": "error",
            "code": "room_expired",
            "detail": "Room has expired",
        }
        for entry in entries:
            await SessionManager.send_json(entry, payload)
            await SessionManager.close_ws(
                entry.websocket,
                code=4010,
                reason="room_expired",
                send_lock=entry.send_lock,
            )

    async def _grace_timer_worker(
        self,
        room_id: str,
        role: ParticipantRole,
        expected_grace_expires_at: int,
    ) -> None:
        current_task = asyncio.current_task()
        to_close: list[ConnectionEntry] = []
        try:
            await asyncio.sleep(self.session_manager.reconnect_grace_seconds)

            async with self._get_registry_lock():
                if room_id not in self._rooms:
                    return

            async with self._get_room_lock(room_id):
                room = self._rooms.get(room_id)
                if room is None or room.status == RoomStatus.EXPIRED:
                    return

                slot = room.participants.get(role)
                if (
                    slot is None
                    or slot.connected
                    or slot.grace_expires_at != expected_grace_expires_at
                ):
                    return

                other_role = (
                    ParticipantRole.GUEST
                    if role == ParticipantRole.HOST
                    else ParticipantRole.HOST
                )
                other_slot = room.participants.get(other_role)

                if (
                    role == ParticipantRole.HOST
                    or other_slot is None
                    or (not other_slot.connected and other_slot.disconnected_at is not None)
                ):
                    logger.info(
                        "grace_timer_expired_room room_id=%s role=%s",
                        room_id,
                        role.value,
                    )
                    to_close = self._expire_room_locked(room)
                else:
                    room.participants[ParticipantRole.GUEST] = None
                    room.capture_status = CaptureStatus.IDLE
                    room.active_capture_number = None
                    room.active_capture_at = None
                    if room.capture_count == 3:
                        room.status = RoomStatus.COMPLETED
                    elif other_slot.connected:
                        room.status = RoomStatus.WAITING
                    else:
                        room.status = RoomStatus.CREATED
                    logger.info(
                        "grace_timer_freed_guest room_id=%s status=%s",
                        room_id,
                        room.status.value,
                    )
        except asyncio.CancelledError:
            return
        finally:
            if current_task is not None and self._grace_tasks.get((room_id, role)) is current_task:
                self._grace_tasks.pop((room_id, role), None)

        await self._close_entries_with_expired(to_close)

    async def create_room(
        self,
        design: Optional[DesignConfig] = None,
    ) -> tuple[RoomState, ParticipantSlot]:
        now = self.session_manager.now_ms()
        expires_at = now + self.room_ttl_ms
        host_slot = self.session_manager.create_slot(ParticipantRole.HOST, now=now)

        async with self._get_registry_lock():
            room_id = self.session_manager.generate_room_id()
            while room_id in self._rooms:
                room_id = self.session_manager.generate_room_id()

            room = RoomState(
                room_id=room_id,
                status=RoomStatus.CREATED,
                participants={
                    ParticipantRole.HOST: host_slot,
                    ParticipantRole.GUEST: None,
                },
                design=design.model_copy(deep=True) if design is not None else DesignConfig(),
                created_at=now,
                expires_at=expires_at,
                last_activity_at=now,
            )
            self._rooms[room_id] = room
            self._connections[room_id] = {}
            logger.info("room_created room_id=%s status=%s", room_id, room.status.value)
            return room.model_copy(deep=True), host_slot.model_copy(deep=True)

    async def get_room(self, room_id: str) -> RoomState:
        async with self._get_registry_lock():
            if room_id not in self._rooms:
                raise RoomNotFoundError()

        to_close: list[ConnectionEntry] = []
        snapshot: Optional[RoomState] = None
        async with self._get_room_lock(room_id):
            room = self._rooms.get(room_id)
            if room is None:
                raise RoomNotFoundError()
            now = self.session_manager.now_ms()
            to_close = self._evaluate_room_locked(room, now)
            if room.status == RoomStatus.EXPIRED:
                snapshot = None
            else:
                snapshot = room.model_copy(deep=True)

        await self._close_entries_with_expired(to_close)
        if snapshot is None:
            raise RoomExpiredError()
        return snapshot

    async def join_room(
        self,
        room_id: str,
        session_id: Optional[str] = None,
    ) -> tuple[RoomState, ParticipantSlot]:
        async with self._get_registry_lock():
            if room_id not in self._rooms:
                raise RoomNotFoundError()

        to_close: list[ConnectionEntry] = []
        result: Optional[tuple[RoomState, ParticipantSlot]] = None
        error_to_raise: Optional[RoomError] = None

        async with self._get_room_lock(room_id):
            room = self._rooms.get(room_id)
            if room is None:
                raise RoomNotFoundError()

            now = self.session_manager.now_ms()
            to_close = self._evaluate_room_locked(room, now)

            if room.status == RoomStatus.EXPIRED:
                error_to_raise = RoomExpiredError()
            else:
                host_slot = room.participants[ParticipantRole.HOST]
                guest_slot = room.participants[ParticipantRole.GUEST]

                matched_slot: Optional[ParticipantSlot] = None
                if host_slot is not None and self.session_manager.verify_session_id(
                    host_slot.session_id, session_id
                ):
                    matched_slot = host_slot
                elif guest_slot is not None and self.session_manager.verify_session_id(
                    guest_slot.session_id, session_id
                ):
                    matched_slot = guest_slot

                if matched_slot is not None:
                    matched_slot.disconnected_at = None
                    matched_slot.grace_expires_at = None
                    matched_slot.last_seen_at = now
                    self._cancel_grace_task_locked(room_id, matched_slot.role)
                    self._touch_activity_locked(room, now)
                    logger.info(
                        "room_reclaimed room_id=%s role=%s status=%s",
                        room_id,
                        matched_slot.role.value,
                        room.status.value,
                    )
                    result = (room.model_copy(deep=True), matched_slot.model_copy(deep=True))
                elif guest_slot is None:
                    new_guest = self.session_manager.create_slot(ParticipantRole.GUEST, now=now)
                    room.participants[ParticipantRole.GUEST] = new_guest
                    if room.status in (RoomStatus.CREATED, RoomStatus.WAITING):
                        room.status = RoomStatus.CONNECTING
                    self._touch_activity_locked(room, now)
                    logger.info(
                        "room_joined room_id=%s role=guest status=%s",
                        room_id,
                        room.status.value,
                    )
                    result = (room.model_copy(deep=True), new_guest.model_copy(deep=True))
                else:
                    error_to_raise = RoomFullError()

        await self._close_entries_with_expired(to_close)
        if error_to_raise is not None:
            raise error_to_raise
        assert result is not None
        return result

    async def connect_ws(
        self,
        room_id: str,
        role_raw: Optional[str],
        session_id: Optional[str],
        websocket: WebSocket,
    ) -> tuple[Optional[ConnectionEntry], Optional[tuple[str, int, str]]]:
        if role_raw not in (ParticipantRole.HOST.value, ParticipantRole.GUEST.value):
            return None, ("invalid_params", 4000, "Invalid or missing role")
        if not session_id or not isinstance(session_id, str) or len(session_id) > 128:
            return None, ("invalid_params", 4000, "Invalid or missing session_id")

        role = ParticipantRole(role_raw)

        async with self._get_registry_lock():
            if room_id not in self._rooms:
                return None, ("room_not_found", 4004, "Room not found")

        to_close_expired: list[ConnectionEntry] = []
        old_entry: Optional[ConnectionEntry] = None
        new_entry: Optional[ConnectionEntry] = None
        error_result: Optional[tuple[str, int, str]] = None
        outbound: list[tuple[ConnectionEntry, dict[str, Any]]] = []

        async with self._get_room_lock(room_id):
            room = self._rooms.get(room_id)
            if room is None:
                return None, ("room_not_found", 4004, "Room not found")

            now = self.session_manager.now_ms()
            to_close_expired = self._evaluate_room_locked(room, now)

            if room.status == RoomStatus.EXPIRED:
                error_result = ("room_expired", 4010, "Room has expired")
            else:
                host_slot = room.participants[ParticipantRole.HOST]
                guest_slot = room.participants[ParticipantRole.GUEST]
                slot = room.participants[role]

                if slot is None:
                    if host_slot is not None and guest_slot is not None:
                        error_result = ("room_full", 4009, "Room is full")
                    else:
                        error_result = ("invalid_session", 4003, "Invalid session for role")
                elif not self.session_manager.verify_session_id(slot.session_id, session_id):
                    if host_slot is not None and guest_slot is not None:
                        error_result = ("room_full", 4009, "Room is full")
                    else:
                        error_result = ("invalid_session", 4003, "Invalid session_id")
                else:
                    capture_aborted = (
                        room.status == RoomStatus.CAPTURING
                        or room.capture_status != CaptureStatus.IDLE
                    )
                    if capture_aborted:
                        if room.active_capture_number is not None:
                            room.capture_acks.pop(room.active_capture_number, None)
                        room.active_capture_number = None
                        room.active_capture_at = None
                        room.capture_status = CaptureStatus.IDLE

                    self._cancel_grace_task_locked(room_id, role)
                    self.session_manager.mark_connected(slot, now=now)
                    self._touch_activity_locked(room, now)

                    if room.status == RoomStatus.COMPLETED:
                        pass
                    elif (
                        host_slot is not None
                        and guest_slot is not None
                        and host_slot.connected
                        and guest_slot.connected
                    ):
                        room.status = (
                            RoomStatus.READY
                            if (host_slot.ready and guest_slot.ready)
                            else RoomStatus.CONNECTING
                        )
                    else:
                        room.status = RoomStatus.WAITING

                    room_conns = self._connections.setdefault(room_id, {})
                    old_entry = room_conns.get(role)
                    new_entry = ConnectionEntry(
                        conn_id=uuid.uuid4().hex,
                        role=role,
                        session_id=session_id,
                        websocket=websocket,
                        send_lock=asyncio.Lock(),
                    )
                    room_conns[role] = new_entry

                    other_role = (
                        ParticipantRole.GUEST
                        if role == ParticipantRole.HOST
                        else ParticipantRole.HOST
                    )
                    peer_entry = room_conns.get(other_role)
                    if capture_aborted and peer_entry is not None:
                        outbound.append(
                            (
                                peer_entry,
                                {
                                    "type": "participant_disconnected",
                                    "role": role.value,
                                    "grace_seconds": self.session_manager.reconnect_grace_seconds,
                                    "capture_aborted": True,
                                    "status": room.status.value,
                                },
                            )
                        )

                    joined_payload: dict[str, Any] = {
                        "type": "participant_joined",
                        "role": role.value,
                        "participants": {
                            "host": bool(host_slot and host_slot.connected),
                            "guest": bool(guest_slot and guest_slot.connected),
                        },
                        "status": room.status.value,
                        "design": room.design.model_dump(mode="json"),
                        "capture_count": room.capture_count,
                    }
                    for conn_entry in room_conns.values():
                        outbound.append((conn_entry, joined_payload))
                    logger.info(
                        "ws_connected room_id=%s role=%s status=%s capture_aborted=%s",
                        room_id,
                        role.value,
                        room.status.value,
                        capture_aborted,
                    )

        await self._close_entries_with_expired(to_close_expired)
        if error_result is not None:
            return None, error_result

        if old_entry is not None:
            await SessionManager.close_ws(
                old_entry.websocket,
                code=4001,
                reason="replaced_by_new_connection",
                send_lock=old_entry.send_lock,
            )

        for entry, payload in outbound:
            await SessionManager.send_json(entry, payload)

        return new_entry, None

    async def disconnect_ws(self, room_id: str, entry: ConnectionEntry) -> None:
        async with self._get_registry_lock():
            if room_id not in self._rooms:
                return

        to_close_expired: list[ConnectionEntry] = []
        outbound: list[tuple[ConnectionEntry, dict[str, Any]]] = []

        async with self._get_room_lock(room_id):
            room = self._rooms.get(room_id)
            if room is None:
                return

            room_conns = self._connections.get(room_id, {})
            current = room_conns.get(entry.role)
            if current is None or current.conn_id != entry.conn_id:
                return

            room_conns.pop(entry.role, None)
            now = self.session_manager.now_ms()
            to_close_expired = self._evaluate_room_locked(room, now)
            if room.status == RoomStatus.EXPIRED:
                pass
            else:
                slot = room.participants.get(entry.role)
                if slot is not None:
                    grace_expires_at = self.session_manager.mark_disconnected(slot, now=now)
                    capture_aborted = False
                    if (
                        room.status == RoomStatus.CAPTURING
                        or room.capture_status != CaptureStatus.IDLE
                    ):
                        capture_aborted = True
                        if room.active_capture_number is not None:
                            room.capture_acks.pop(room.active_capture_number, None)
                        room.active_capture_number = None
                        room.active_capture_at = None
                        room.capture_status = CaptureStatus.IDLE

                    if room.status != RoomStatus.COMPLETED:
                        room.status = RoomStatus.WAITING

                    self._schedule_grace_task_locked(
                        room_id, entry.role, grace_expires_at
                    )

                    other_role = (
                        ParticipantRole.GUEST
                        if entry.role == ParticipantRole.HOST
                        else ParticipantRole.HOST
                    )
                    peer_entry = room_conns.get(other_role)
                    if peer_entry is not None:
                        outbound.append(
                            (
                                peer_entry,
                                {
                                    "type": "participant_disconnected",
                                    "role": entry.role.value,
                                    "grace_seconds": self.session_manager.reconnect_grace_seconds,
                                    "capture_aborted": capture_aborted,
                                    "status": room.status.value,
                                },
                            )
                        )
                    logger.info(
                        "ws_disconnected room_id=%s role=%s capture_aborted=%s status=%s",
                        room_id,
                        entry.role.value,
                        capture_aborted,
                        room.status.value,
                    )

        await self._close_entries_with_expired(to_close_expired)
        for target, payload in outbound:
            await SessionManager.send_json(target, payload)

    async def handle_ws_event(
        self,
        room_id: str,
        entry: ConnectionEntry,
        msg: dict[str, Any],
    ) -> Optional[tuple[str, int, str]]:
        event_type = msg.get("type")
        if not isinstance(event_type, str) or not event_type:
            await SessionManager.send_json(
                entry,
                {
                    "type": "error",
                    "code": "invalid_message",
                    "detail": "Missing or invalid event type",
                },
            )
            return None

        async with self._get_registry_lock():
            if room_id not in self._rooms:
                return ("room_not_found", 4004, "Room not found")

        to_close_expired: list[ConnectionEntry] = []
        outbound: list[tuple[ConnectionEntry, dict[str, Any]]] = []
        close_error: Optional[tuple[str, int, str]] = None

        async with self._get_room_lock(room_id):
            room = self._rooms.get(room_id)
            if room is None:
                return ("room_not_found", 4004, "Room not found")

            now = self.session_manager.now_ms()
            to_close_expired = self._evaluate_room_locked(room, now)
            if room.status == RoomStatus.EXPIRED:
                close_error = ("room_expired", 4010, "Room has expired")
            else:
                room_conns = self._connections.get(room_id, {})
                current = room_conns.get(entry.role)
                if current is None or current.conn_id != entry.conn_id:
                    return None

                other_role = (
                    ParticipantRole.GUEST
                    if entry.role == ParticipantRole.HOST
                    else ParticipantRole.HOST
                )
                peer_entry = room_conns.get(other_role)

                if event_type == "clock_sync_ping":
                    client_sent_at = msg.get("client_sent_at")
                    if (
                        isinstance(client_sent_at, bool)
                        or not isinstance(client_sent_at, (int, float))
                        or not math.isfinite(client_sent_at)
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_message",
                                    "detail": "Invalid client_sent_at",
                                },
                            )
                        )
                    else:
                        self._touch_activity_locked(room, now)
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "clock_sync_pong",
                                    "client_sent_at": client_sent_at,
                                    "server_time": now,
                                },
                            )
                        )

                elif event_type == "participant_ready":
                    slot = room.participants.get(entry.role)
                    if slot is not None:
                        slot.ready = True
                        slot.last_seen_at = now
                    self._touch_activity_locked(room, now)

                    host_slot = room.participants[ParticipantRole.HOST]
                    guest_slot = room.participants[ParticipantRole.GUEST]
                    if (
                        host_slot is not None
                        and guest_slot is not None
                        and host_slot.connected
                        and guest_slot.connected
                        and host_slot.ready
                        and guest_slot.ready
                        and room.status in (RoomStatus.CREATED, RoomStatus.WAITING, RoomStatus.CONNECTING)
                    ):
                        room.status = (
                            RoomStatus.COMPLETED
                            if room.capture_count == 3
                            else RoomStatus.READY
                        )

                    if peer_entry is not None:
                        outbound.append(
                            (
                                peer_entry,
                                {
                                    "type": "participant_ready",
                                    "role": entry.role.value,
                                    "status": room.status.value,
                                },
                            )
                        )

                elif event_type in ("offer", "answer", "ice_candidate"):
                    relayed: dict[str, Any] = {
                        "type": event_type,
                        "from": entry.role.value,
                    }
                    valid = False
                    if event_type in ("offer", "answer"):
                        if "sdp" in msg or "payload" in msg:
                            valid = True
                            if "sdp" in msg:
                                ok, clean_sdp = _sanitize_sdp_payload(msg["sdp"])
                                if not ok:
                                    valid = False
                                else:
                                    relayed["sdp"] = clean_sdp
                            if valid and "payload" in msg:
                                ok, clean_payload = _sanitize_sdp_payload(msg["payload"])
                                if not ok:
                                    valid = False
                                else:
                                    relayed["payload"] = clean_payload
                    else:
                        if "candidate" in msg or "payload" in msg:
                            valid = True
                            if "candidate" in msg:
                                raw_cand = msg["candidate"]
                                if raw_cand is None or isinstance(raw_cand, str):
                                    relayed["candidate"] = raw_cand
                                elif isinstance(raw_cand, dict):
                                    ok, clean_cand = _sanitize_ice_dict(raw_cand)
                                    if not ok:
                                        valid = False
                                    else:
                                        relayed["candidate"] = clean_cand
                                else:
                                    valid = False
                            if valid and "sdpMid" in msg:
                                sdp_mid = msg["sdpMid"]
                                if sdp_mid is not None and not isinstance(sdp_mid, str):
                                    valid = False
                                else:
                                    relayed["sdpMid"] = sdp_mid
                            if valid and "sdpMLineIndex" in msg:
                                sdp_mline = msg["sdpMLineIndex"]
                                if sdp_mline is not None and (
                                    isinstance(sdp_mline, bool)
                                    or not isinstance(sdp_mline, int)
                                ):
                                    valid = False
                                else:
                                    relayed["sdpMLineIndex"] = sdp_mline
                            if valid and "usernameFragment" in msg:
                                ufrag = msg["usernameFragment"]
                                if ufrag is not None and not isinstance(ufrag, str):
                                    valid = False
                                else:
                                    relayed["usernameFragment"] = ufrag
                            if valid and "payload" in msg:
                                raw_payload = msg["payload"]
                                if raw_payload is None or isinstance(raw_payload, str):
                                    relayed["payload"] = raw_payload
                                elif isinstance(raw_payload, dict):
                                    ok, clean_payload = _sanitize_ice_dict(raw_payload)
                                    if not ok:
                                        valid = False
                                    else:
                                        relayed["payload"] = clean_payload
                                else:
                                    valid = False

                    if not valid:
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_message",
                                    "detail": f"Invalid {event_type} payload",
                                },
                            )
                        )
                    else:
                        self._touch_activity_locked(room, now)
                        if peer_entry is not None:
                            outbound.append((peer_entry, relayed))

                elif event_type == "design_updated":
                    raw_design = msg.get("design")
                    if not isinstance(raw_design, dict):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_design",
                                    "detail": "design must be an object",
                                },
                            )
                        )
                    else:
                        merged = {**room.design.model_dump(mode="python"), **raw_design}
                        try:
                            validated = DesignConfig.model_validate(merged)
                        except ValidationError:
                            outbound.append(
                                (
                                    entry,
                                    {
                                        "type": "error",
                                        "code": "invalid_design",
                                        "detail": "Invalid design configuration",
                                    },
                                )
                            )
                        else:
                            room.design = validated
                            self._touch_activity_locked(room, now)
                            payload = {
                                "type": "design_updated",
                                "design": room.design.model_dump(mode="json"),
                                "updated_by": entry.role.value,
                            }
                            for target in room_conns.values():
                                outbound.append((target, payload))

                elif event_type == "capture_request":
                    host_slot = room.participants[ParticipantRole.HOST]
                    guest_slot = room.participants[ParticipantRole.GUEST]
                    if (
                        host_slot is None
                        or guest_slot is None
                        or not host_slot.connected
                        or not guest_slot.connected
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "peer_disconnected",
                                    "detail": "Both participants must be connected",
                                },
                            )
                        )
                    elif room.status == RoomStatus.CAPTURING or room.capture_status != CaptureStatus.IDLE:
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "capture_in_progress",
                                    "detail": "Capture already in progress",
                                },
                            )
                        )
                    elif room.status == RoomStatus.COMPLETED or room.capture_count >= 3:
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "session_completed",
                                    "detail": "All 3 captures already completed",
                                },
                            )
                        )
                    elif room.status != RoomStatus.READY:
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "room_not_ready",
                                    "detail": "Room is not ready for capture",
                                },
                            )
                        )
                    else:
                        expected_num = room.capture_count + 1
                        req_num = msg.get("capture_number")
                        if req_num is not None and (
                            isinstance(req_num, bool)
                            or not isinstance(req_num, int)
                            or req_num != expected_num
                        ):
                            outbound.append(
                                (
                                    entry,
                                    {
                                        "type": "error",
                                        "code": "invalid_capture_number",
                                        "detail": f"Expected capture_number {expected_num}",
                                    },
                                )
                            )
                        else:
                            capture_at = now + CAPTURE_COUNTDOWN_LEAD_MS
                            room.status = RoomStatus.CAPTURING
                            room.capture_status = CaptureStatus.SCHEDULED
                            room.active_capture_number = expected_num
                            room.active_capture_at = capture_at
                            room.capture_acks[expected_num] = set()
                            self._touch_activity_locked(room, now)
                            payload = {
                                "type": "capture_scheduled",
                                "capture_number": expected_num,
                                "capture_at": capture_at,
                                "server_time": now,
                                "requested_by": entry.role.value,
                            }
                            for target in room_conns.values():
                                outbound.append((target, payload))

                elif event_type == "capture_complete":
                    capture_number = msg.get("capture_number")
                    if (
                        isinstance(capture_number, bool)
                        or not isinstance(capture_number, int)
                        or capture_number not in (1, 2, 3)
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_capture_state",
                                    "detail": "Invalid capture_number",
                                },
                            )
                        )
                    elif capture_number <= room.capture_count and room.status in (
                        RoomStatus.READY,
                        RoomStatus.COMPLETED,
                    ):
                        self._touch_activity_locked(room, now)
                    elif (
                        room.status != RoomStatus.CAPTURING
                        or room.active_capture_number != capture_number
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_capture_state",
                                    "detail": "No matching active capture",
                                },
                            )
                        )
                    else:
                        self._touch_activity_locked(room, now)
                        acks = room.capture_acks.setdefault(capture_number, set())
                        if entry.role not in acks:
                            acks.add(entry.role)
                            if len(acks) < 2:
                                room.capture_status = CaptureStatus.TRANSFERRING
                            else:
                                room.capture_count = capture_number
                                room.capture_status = CaptureStatus.IDLE
                                room.active_capture_number = None
                                room.active_capture_at = None
                                room.status = (
                                    RoomStatus.COMPLETED
                                    if room.capture_count >= 3
                                    else RoomStatus.READY
                                )
                                payload = {
                                    "type": "capture_complete",
                                    "capture_number": capture_number,
                                    "capture_count": room.capture_count,
                                    "status": room.status.value,
                                }
                                for target in room_conns.values():
                                    outbound.append((target, payload))

                elif event_type == "retake_request":
                    host_slot = room.participants[ParticipantRole.HOST]
                    guest_slot = room.participants[ParticipantRole.GUEST]
                    if (
                        room.status != RoomStatus.COMPLETED
                        or room.capture_status != CaptureStatus.IDLE
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "invalid_state",
                                    "detail": "Retake only allowed after completion",
                                },
                            )
                        )
                    elif (
                        host_slot is None
                        or guest_slot is None
                        or not host_slot.connected
                        or not guest_slot.connected
                    ):
                        outbound.append(
                            (
                                entry,
                                {
                                    "type": "error",
                                    "code": "peer_disconnected",
                                    "detail": "Both participants must be connected",
                                },
                            )
                        )
                    else:
                        room.status = (
                            RoomStatus.READY
                            if (host_slot.ready and guest_slot.ready)
                            else RoomStatus.CONNECTING
                        )
                        room.capture_count = 0
                        room.capture_status = CaptureStatus.IDLE
                        room.active_capture_number = None
                        room.active_capture_at = None
                        room.capture_acks.clear()
                        self._touch_activity_locked(room, now)
                        payload = {
                            "type": "retake_request",
                            "status": room.status.value,
                            "capture_count": 0,
                            "capture_status": room.capture_status.value,
                            "requested_by": entry.role.value,
                        }
                        for target in room_conns.values():
                            outbound.append((target, payload))

                else:
                    outbound.append(
                        (
                            entry,
                            {
                                "type": "error",
                                "code": "unknown_event",
                                "detail": "Unsupported event type",
                            },
                        )
                    )

        await self._close_entries_with_expired(to_close_expired)
        if close_error is not None:
            return close_error

        for target, payload in outbound:
            await SessionManager.send_json(target, payload)

        return None

    async def sweep_expired_rooms(self) -> list[str]:
        async with self._get_registry_lock():
            room_ids = list(self._rooms.keys())

        now = self.session_manager.now_ms()
        newly_expired: list[str] = []
        to_purge: list[str] = []
        to_close: list[ConnectionEntry] = []

        for room_id in room_ids:
            async with self._get_room_lock(room_id):
                room = self._rooms.get(room_id)
                if room is None:
                    continue
                was_expired = room.status == RoomStatus.EXPIRED
                closed_here = self._evaluate_room_locked(room, now)
                if closed_here:
                    to_close.extend(closed_here)
                if not was_expired and room.status == RoomStatus.EXPIRED:
                    newly_expired.append(room_id)
                if room.status == RoomStatus.EXPIRED and now >= (
                    room.expires_at + self.tombstone_ttl_ms
                ):
                    to_purge.append(room_id)

        await self._close_entries_with_expired(to_close)

        if to_purge:
            async with self._get_registry_lock():
                loop = asyncio.get_running_loop()
                locks_map = self._room_locks.get(loop)
                for room_id in to_purge:
                    room = self._rooms.get(room_id)
                    if (
                        room is not None
                        and room.status == RoomStatus.EXPIRED
                        and now >= (room.expires_at + self.tombstone_ttl_ms)
                    ):
                        self._rooms.pop(room_id, None)
                        self._connections.pop(room_id, None)
                        self._cancel_all_room_grace_tasks_locked(room_id)
                        if locks_map is not None:
                            locks_map.pop(room_id, None)

        return newly_expired

    async def shutdown(self) -> None:
        tasks = list(self._grace_tasks.values())
        self._grace_tasks.clear()
        for task in tasks:
            if not task.done():
                task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

        all_entries: list[ConnectionEntry] = []
        for room_conns in self._connections.values():
            all_entries.extend(room_conns.values())
        self._connections.clear()

        for entry in all_entries:
            await SessionManager.close_ws(
                entry.websocket,
                code=1001,
                reason="server_shutdown",
                send_lock=entry.send_lock,
            )
