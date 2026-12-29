from __future__ import annotations

from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator


class RoomStatus(str, Enum):
    CREATED = "created"
    WAITING = "waiting"
    CONNECTING = "connecting"
    READY = "ready"
    CAPTURING = "capturing"
    COMPLETED = "completed"
    EXPIRED = "expired"


class ParticipantRole(str, Enum):
    HOST = "host"
    GUEST = "guest"


class CaptureStatus(str, Enum):
    IDLE = "idle"
    SCHEDULED = "scheduled"
    TRANSFERRING = "transferring"


class WebsiteTheme(str, Enum):
    DARKROOM = "darkroom"
    RETRO = "retro"
    Y2K = "y2k"
    MINIMAL = "minimal"


class PhotostripFormat(str, Enum):
    CLASSIC = "classic"
    POLAROID = "polaroid"
    FILM_NEGATIVE = "film_negative"
    CONTACT_SHEET = "contact_sheet"


class VisualStyling(str, Enum):
    SUBTLE_ELEGANT = "subtle_elegant"
    RICH_EXPRESSIVE = "rich_expressive"
    PLAYFUL_ANIMATED = "playful_animated"
    ANALOG_NOSTALGIC = "analog_nostalgic"


class DesignConfig(BaseModel):
    website_theme: WebsiteTheme = WebsiteTheme.DARKROOM
    photostrip_format: PhotostripFormat = PhotostripFormat.CLASSIC
    visual_styling: VisualStyling = VisualStyling.SUBTLE_ELEGANT
    caption: str = Field(default="", max_length=60)

    @field_validator("caption", mode="before")
    @classmethod
    def coerce_none_caption(cls, value: object) -> object:
        return "" if value is None else value


class DesignConfigUpdate(BaseModel):
    website_theme: Optional[WebsiteTheme] = None
    photostrip_format: Optional[PhotostripFormat] = None
    visual_styling: Optional[VisualStyling] = None
    caption: Optional[str] = Field(default=None, max_length=60)


class ParticipantSlot(BaseModel):
    role: ParticipantRole
    session_id: str
    connected: bool = False
    ready: bool = False
    joined_at: int
    last_seen_at: int
    disconnected_at: Optional[int] = None
    grace_expires_at: Optional[int] = None


class RoomState(BaseModel):
    room_id: str
    status: RoomStatus = RoomStatus.CREATED
    participants: dict[ParticipantRole, Optional[ParticipantSlot]] = Field(
        default_factory=lambda: {
            ParticipantRole.HOST: None,
            ParticipantRole.GUEST: None,
        }
    )
    design: DesignConfig = Field(default_factory=DesignConfig)
    capture_count: int = Field(default=0, ge=0, le=3)
    capture_status: CaptureStatus = CaptureStatus.IDLE
    active_capture_number: Optional[int] = Field(default=None, ge=1, le=3)
    active_capture_at: Optional[int] = None
    capture_acks: dict[int, set[ParticipantRole]] = Field(default_factory=dict)
    created_at: int
    expires_at: int
    last_activity_at: int


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class IceServerEntry(BaseModel):
    urls: str | list[str]
    username: Optional[str] = None
    credential: Optional[str] = None


class IceServersResponse(BaseModel):
    ice_servers: list[IceServerEntry]


class CreateRoomRequest(BaseModel):
    design: Optional[DesignConfig] = None


class CreateRoomResponse(BaseModel):
    room_id: str
    invite_url: str
    status: RoomStatus
    role: ParticipantRole
    session_id: str
    design: DesignConfig
    created_at: int
    expires_at: int


class ParticipantPresence(BaseModel):
    host: bool
    guest: bool


class RoomDetailResponse(BaseModel):
    room_id: str
    status: RoomStatus
    occupancy: int
    max_participants: int = 2
    participants: ParticipantPresence
    design: DesignConfig
    capture_count: int
    capture_status: CaptureStatus
    created_at: int
    expires_at: int


class JoinRoomRequest(BaseModel):
    session_id: Optional[str] = None


class JoinRoomResponse(BaseModel):
    room_id: str
    role: ParticipantRole
    session_id: str
    status: RoomStatus
    design: DesignConfig
    capture_count: int
    expires_at: int
