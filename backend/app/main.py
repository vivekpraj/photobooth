from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import os
from typing import Callable, Optional

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.routes.rooms import router as rooms_router
from app.services.room_manager import RoomError, RoomManager
from app.websocket.signaling import router as signaling_router

DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def parse_cors_origins(raw: str) -> list[str]:
    origins: list[str] = []
    for item in raw.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned:
            origins.append(cleaned)
    return origins or ["http://localhost:3000"]


def create_app(
    room_ttl_seconds: Optional[float] = None,
    reconnect_grace_seconds: Optional[float] = None,
    sweep_interval_seconds: Optional[float] = None,
    clock_ms: Optional[Callable[[], int]] = None,
) -> FastAPI:
    room_manager = RoomManager(
        room_ttl_seconds=room_ttl_seconds,
        reconnect_grace_seconds=reconnect_grace_seconds,
        clock_ms=clock_ms,
    )

    if sweep_interval_seconds is not None:
        effective_sweep_interval = float(sweep_interval_seconds)
    else:
        effective_sweep_interval = min(
            5.0, max(0.05, room_manager.room_ttl_seconds / 2.0)
        )

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        stop_event = asyncio.Event()

        async def _sweep_loop() -> None:
            while not stop_event.is_set():
                try:
                    await asyncio.wait_for(
                        stop_event.wait(), timeout=effective_sweep_interval
                    )
                    break
                except asyncio.TimeoutError:
                    await room_manager.sweep_expired_rooms()

        sweep_task = asyncio.create_task(_sweep_loop())
        try:
            yield
        finally:
            stop_event.set()
            sweep_task.cancel()
            await asyncio.gather(sweep_task, return_exceptions=True)
            await room_manager.shutdown()

    application = FastAPI(
        title="DualBooth Signaling API",
        version="1.0.0",
        lifespan=lifespan,
    )
    application.state.room_manager = room_manager

    cors_origins = parse_cors_origins(os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS))
    application.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=("*" not in cors_origins),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(RoomError)
    async def room_error_handler(_request: Request, exc: RoomError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "code": exc.code},
        )

    application.include_router(rooms_router)
    application.include_router(signaling_router)

    return application


app = create_app()
