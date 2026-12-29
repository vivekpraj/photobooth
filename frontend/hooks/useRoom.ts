"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ParticipantRole, RoomStatus } from "@/lib/api";
import {
  aggregateClockOffsets,
  computeClockOffsetSample,
  type ClockSyncSample,
} from "@/lib/captureSync";
import {
  DEFAULT_DESIGN_CONFIG,
  type DesignConfig,
} from "@/lib/designConfig";
import { DualBoothSocket, type InboundWsEvent } from "@/lib/websocket";

export function useRoom(params: {
  roomId: string;
  role: ParticipantRole | null;
  sessionId: string | null;
  initialDesign?: DesignConfig;
  onWsEvent?: (event: InboundWsEvent) => void;
}) {
  const { roomId, role, sessionId, initialDesign, onWsEvent } = params;
  const [wsConnected, setWsConnected] = useState(false);
  const [roomStatus, setRoomStatus] = useState<RoomStatus>("waiting");
  const [peerConnected, setPeerConnected] = useState(false);
  const [peerReady, setPeerReady] = useState(false);
  const [serverCaptureCount, setServerCaptureCount] = useState(0);
  const [design, setDesign] = useState<DesignConfig>(
    initialDesign ?? DEFAULT_DESIGN_CONFIG
  );
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsError, setWsError] = useState<string | null>(null);

  const socketRef = useRef<DualBoothSocket | null>(null);
  const clockSamplesRef = useRef<ClockSyncSample[]>([]);
  const onWsEventRef = useRef(onWsEvent);
  onWsEventRef.current = onWsEvent;

  useEffect(() => {
    if (initialDesign) {
      setDesign(initialDesign);
    }
  }, [initialDesign]);

  useEffect(() => {
    if (!roomId || !role || !sessionId) return;

    const socket = new DualBoothSocket(roomId, role, sessionId, {
      onOpen: () => {
        setWsConnected(true);
        setWsError(null);
        // Burst of 4 clock sync pings to estimate offset cleanly
        for (let i = 0; i < 4; i++) {
          setTimeout(() => socket.sendClockSyncPing(), i * 120);
        }
      },
      onEvent: (event) => {
        switch (event.type) {
          case "clock_sync_pong": {
            const sample = computeClockOffsetSample(
              event.client_sent_at,
              event.server_time,
              Date.now()
            );
            clockSamplesRef.current = [
              ...clockSamplesRef.current.slice(-9),
              sample,
            ];
            setServerOffsetMs(aggregateClockOffsets(clockSamplesRef.current));
            break;
          }
          case "participant_joined": {
            setRoomStatus(event.status);
            if (event.role !== role) {
              setPeerConnected(true);
            }
            break;
          }
          case "participant_ready": {
            setRoomStatus(event.status);
            if (event.role !== role) {
              setPeerConnected(true);
              setPeerReady(true);
            }
            break;
          }
          case "participant_disconnected": {
            setRoomStatus(event.status);
            if (event.role !== role) {
              setPeerConnected(false);
              setPeerReady(false);
            }
            break;
          }
          case "design_updated": {
            setDesign(event.design);
            break;
          }
          case "capture_scheduled": {
            setRoomStatus("capturing");
            break;
          }
          case "capture_complete": {
            setRoomStatus(event.status);
            setServerCaptureCount(event.capture_count);
            break;
          }
          case "retake_request": {
            setRoomStatus(event.status);
            setServerCaptureCount(0);
            break;
          }
          case "error": {
            setWsError(event.detail);
            break;
          }
        }
        onWsEventRef.current?.(event);
      },
      onClose: () => {
        setWsConnected(false);
      },
      onError: () => {
        setWsError("WebSocket connection error");
      },
    });

    socketRef.current = socket;
    socket.connect();

    const syncInterval = setInterval(() => {
      socket.sendClockSyncPing();
    }, 30000);

    return () => {
      clearInterval(syncInterval);
      socket.close();
      socketRef.current = null;
    };
  }, [roomId, role, sessionId]);

  const updateDesign = useCallback((patch: Partial<DesignConfig>) => {
    setDesign((prev) => ({ ...prev, ...patch }));
    socketRef.current?.sendDesignUpdate(patch);
  }, []);

  return {
    socketRef,
    wsConnected,
    roomStatus,
    setRoomStatus,
    peerConnected,
    setPeerConnected,
    peerReady,
    setPeerReady,
    serverCaptureCount,
    setServerCaptureCount,
    design,
    setDesign,
    updateDesign,
    serverOffsetMs,
    wsError,
    setWsError,
  };
}
