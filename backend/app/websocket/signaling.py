from __future__ import annotations

import json
import logging
import re
from typing import Any, Optional

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from starlette.websockets import WebSocketDisconnected

from app.services.room_manager import RoomManager
from app.services.session_manager import SessionManager

logger = logging.getLogger("dualbooth.signaling")

router = APIRouter()

MAX_WS_MESSAGE_BYTES = 65536
FORBIDDEN_PHOTO_KEYS = frozenset(
    {
        "image",
        "image_data",
        "photo",
        "photo_data",
        "jpeg",
        "jpeg_data",
        "png",
        "png_data",
        "blob",
        "frame",
        "frame_data",
        "data_url",
        "dataurl",
        "pixels",
        "base64",
    }
)
FORBIDDEN_DATA_URL_RE = re.compile(
    r"data\s*:\s*image/"
    r"|data\s*:[^,]{0,64};\s*base64,"
    r"|image/(?:jpeg|jpg|png|webp|gif|bmp|avif|heic|heif)\s*;\s*base64,",
    re.IGNORECASE,
)


def _contains_forbidden_photo_payload(value: Any) -> bool:
    stack: list[Any] = [value]
    while stack:
        current = stack.pop()
        if isinstance(current, str):
            if FORBIDDEN_DATA_URL_RE.search(current):
                return True
        elif isinstance(current, dict):
            for key, item in current.items():
                if isinstance(key, str):
                    if key.strip().lower() in FORBIDDEN_PHOTO_KEYS:
                        return True
                    if FORBIDDEN_DATA_URL_RE.search(key):
                        return True
                else:
                    stack.append(key)
                stack.append(item)
        elif isinstance(current, (list, tuple, set, frozenset)):
            stack.extend(current)
    return False


@router.websocket("/ws/{room_id}")
async def websocket_signaling(
    websocket: WebSocket,
    room_id: str,
    role: Optional[str] = Query(default=None),
    session_id: Optional[str] = Query(default=None),
) -> None:
    await websocket.accept()

    room_manager: RoomManager = websocket.app.state.room_manager
    entry, connect_error = await room_manager.connect_ws(
        room_id=room_id,
        role_raw=role,
        session_id=session_id,
        websocket=websocket,
    )

    if connect_error is not None or entry is None:
        code_str, close_code, detail = connect_error or (
            "invalid_session",
            4003,
            "Invalid session",
        )
        logger.info(
            "ws_rejected room_id=%s role=%s error_code=%s",
            room_id,
            role,
            code_str,
        )
        try:
            await websocket.send_json(
                {"type": "error", "code": code_str, "detail": detail}
            )
        except Exception:
            pass
        await SessionManager.close_ws(websocket, code=close_code, reason=code_str)
        return

    try:
        while True:
            raw_msg = await websocket.receive()
            msg_type = raw_msg.get("type")
            if msg_type == "websocket.disconnect":
                break

            if raw_msg.get("bytes") is not None:
                byte_len = len(raw_msg["bytes"])
                logger.warning(
                    "ws_binary_rejected room_id=%s role=%s error_code=binary_not_allowed byte_len=%d",
                    room_id,
                    entry.role.value,
                    byte_len,
                )
                await SessionManager.send_json(
                    entry,
                    {
                        "type": "error",
                        "code": "binary_not_allowed",
                        "detail": "Binary frames are not allowed on signaling channel",
                    },
                )
                await SessionManager.close_ws(
                    websocket,
                    code=4008,
                    reason="binary_not_allowed",
                    send_lock=entry.send_lock,
                )
                break

            text = raw_msg.get("text")
            if text is None:
                continue

            byte_len = len(text.encode("utf-8"))
            if byte_len > MAX_WS_MESSAGE_BYTES:
                logger.warning(
                    "ws_payload_too_large room_id=%s role=%s error_code=payload_too_large byte_len=%d",
                    room_id,
                    entry.role.value,
                    byte_len,
                )
                await SessionManager.send_json(
                    entry,
                    {
                        "type": "error",
                        "code": "payload_too_large",
                        "detail": "Message exceeds 65536 byte limit",
                    },
                )
                await SessionManager.close_ws(
                    websocket,
                    code=1009,
                    reason="payload_too_large",
                    send_lock=entry.send_lock,
                )
                break

            try:
                parsed = json.loads(text)
            except ValueError:
                logger.info(
                    "ws_invalid_json room_id=%s role=%s error_code=invalid_message byte_len=%d",
                    room_id,
                    entry.role.value,
                    byte_len,
                )
                await SessionManager.send_json(
                    entry,
                    {
                        "type": "error",
                        "code": "invalid_message",
                        "detail": "Message must be valid JSON",
                    },
                )
                continue

            if not isinstance(parsed, dict) or not isinstance(parsed.get("type"), str):
                logger.info(
                    "ws_invalid_shape room_id=%s role=%s error_code=invalid_message byte_len=%d",
                    room_id,
                    entry.role.value,
                    byte_len,
                )
                await SessionManager.send_json(
                    entry,
                    {
                        "type": "error",
                        "code": "invalid_message",
                        "detail": "Message must be a JSON object with string type",
                    },
                )
                continue

            if _contains_forbidden_photo_payload(parsed):
                logger.warning(
                    "ws_photo_rejected room_id=%s role=%s error_code=photo_payload_rejected byte_len=%d",
                    room_id,
                    entry.role.value,
                    byte_len,
                )
                await SessionManager.send_json(
                    entry,
                    {
                        "type": "error",
                        "code": "photo_payload_rejected",
                        "detail": "Photo payloads are not permitted on the server",
                    },
                )
                continue

            event_type = parsed.get("type")
            logger.debug(
                "ws_event room_id=%s role=%s event_type=%s byte_len=%d",
                room_id,
                entry.role.value,
                event_type,
                byte_len,
            )

            close_error = await room_manager.handle_ws_event(room_id, entry, parsed)
            if close_error is not None:
                code_str, close_code, detail = close_error
                await SessionManager.send_json(
                    entry,
                    {"type": "error", "code": code_str, "detail": detail},
                )
                await SessionManager.close_ws(
                    websocket,
                    code=close_code,
                    reason=code_str,
                    send_lock=entry.send_lock,
                )
                break
    except (WebSocketDisconnect, WebSocketDisconnected):
        pass
    finally:
        await room_manager.disconnect_ws(room_id, entry)
