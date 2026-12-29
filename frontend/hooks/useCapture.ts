"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ParticipantRole } from "@/lib/api";
import {
  scheduleCaptureCountdown,
  type ScheduledCaptureHandle,
} from "@/lib/captureSync";
import type { CapturedPair } from "@/lib/imageComposer";
import { playCountdownBeep, playShutterClick } from "@/lib/soundFx";
import type { DualBoothSocket } from "@/lib/websocket";

export type CapturePhase =
  | "idle"
  | "countdown"
  | "transferring"
  | "completed";

export function useCapture(params: {
  role: ParticipantRole | null;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  serverOffsetMs: number;
  serverCaptureCount: number;
  socketRef: React.MutableRefObject<DualBoothSocket | null>;
  sendFrame: (captureNumber: number, blob: Blob) => Promise<boolean>;
  muted?: boolean;
}) {
  const {
    role,
    localVideoRef,
    serverOffsetMs,
    serverCaptureCount,
    socketRef,
    sendFrame,
    muted = false,
  } = params;

  const [capturePhase, setCapturePhase] = useState<CapturePhase>("idle");
  const [activeShot, setActiveShot] = useState<number>(0);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [flashActive, setFlashActive] = useState(false);
  const [pairs, setPairs] = useState<CapturedPair[]>([]);

  const localFramesRef = useRef<Map<number, Blob>>(new Map());
  const remoteFramesRef = useRef<Map<number, Blob>>(new Map());
  const localBurstsRef = useRef<Map<number, Blob[]>>(new Map());
  const remoteBurstsRef = useRef<Map<number, Blob[]>>(new Map());
  const countdownHandleRef = useRef<ScheduledCaptureHandle | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const tryAssemblePair = useCallback(
    (captureNumber: number) => {
      const localBlob = localFramesRef.current.get(captureNumber);
      const remoteBlob = remoteFramesRef.current.get(captureNumber);
      if (!localBlob || !remoteBlob || !role) return;

      const hostBlob = role === "host" ? localBlob : remoteBlob;
      const guestBlob = role === "guest" ? localBlob : remoteBlob;

      setPairs((prev) => {
        const filtered = prev.filter((p) => p.captureNumber !== captureNumber);
        const next = [
          ...filtered,
          {
            captureNumber: captureNumber as 1 | 2 | 3,
            hostBlob,
            guestBlob,
          },
        ].sort((a, b) => a.captureNumber - b.captureNumber);
        if (next.length >= 3) {
          setCapturePhase("completed");
        }
        return next;
      });
    },
    [role]
  );

  const captureLocalFrame = useCallback(
    async (quality = 0.9): Promise<Blob | null> => {
      const video = localVideoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
        return null;
      }
      const canvas =
        offscreenCanvasRef.current ?? document.createElement("canvas");
      offscreenCanvasRef.current = canvas;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      // Mirror horizontally on both sides so live preview & final strip match 1-to-1
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();

      return new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
      });
    },
    [localVideoRef]
  );

  const handleCaptureScheduled = useCallback(
    (captureNumber: number, captureAtServerMs: number) => {
      countdownHandleRef.current?.cancel();
      setCapturePhase("countdown");
      setActiveShot(captureNumber);
      setCountdownSeconds(3);

      countdownHandleRef.current = scheduleCaptureCountdown({
        captureAtServerMs,
        serverOffsetMs,
        onTick: (sec) => {
          setCountdownSeconds(sec);
          playCountdownBeep(sec, muted);
          if (sec === 2 || sec === 1) {
            const burstIdx = sec === 2 ? 1 : 2;
            captureLocalFrame(0.55).then((b) => {
              if (!b) return;
              const list = localBurstsRef.current.get(captureNumber) ?? [];
              localBurstsRef.current.set(captureNumber, [...list.slice(-1), b]);
              sendFrame(captureNumber * 100 + burstIdx, b);
            });
          }
        },
        onCapture: async () => {
          setCountdownSeconds(null);
          setFlashActive(true);
          playShutterClick(muted);
          setTimeout(() => setFlashActive(false), 220);
          setCapturePhase("transferring");

          const blob = await captureLocalFrame();
          if (blob) {
            const prevBursts = localBurstsRef.current.get(captureNumber) ?? [];
            localBurstsRef.current.set(captureNumber, [...prevBursts.slice(-2), blob]);
            localFramesRef.current.set(captureNumber, blob);
            await sendFrame(captureNumber, blob);
            tryAssemblePair(captureNumber);
          }
          socketRef.current?.sendCaptureComplete(captureNumber);
        },
      });
    },
    [captureLocalFrame, sendFrame, serverOffsetMs, socketRef, tryAssemblePair]
  );

  const handleRemoteFrame = useCallback(
    (captureNumber: number, blob: Blob) => {
      if (captureNumber >= 100) {
        const shotNum = Math.floor(captureNumber / 100);
        const list = remoteBurstsRef.current.get(shotNum) ?? [];
        remoteBurstsRef.current.set(shotNum, [...list.slice(-1), blob]);
        return;
      }
      remoteFramesRef.current.set(captureNumber, blob);
      tryAssemblePair(captureNumber);
    },
    [tryAssemblePair]
  );

  const handleCaptureCompleteEvent = useCallback((captureCount: number) => {
    if (captureCount >= 3) {
      setCapturePhase("completed");
    } else {
      setCapturePhase("idle");
    }
  }, []);

  const abortActiveCapture = useCallback(() => {
    countdownHandleRef.current?.cancel();
    countdownHandleRef.current = null;
    setCountdownSeconds(null);
    setCapturePhase((prev) => (prev === "completed" ? "completed" : "idle"));
  }, []);

  const clearMemory = useCallback(() => {
    countdownHandleRef.current?.cancel();
    countdownHandleRef.current = null;
    localFramesRef.current.clear();
    remoteFramesRef.current.clear();
    localBurstsRef.current.clear();
    remoteBurstsRef.current.clear();
    if (offscreenCanvasRef.current) {
      offscreenCanvasRef.current.width = 0;
      offscreenCanvasRef.current.height = 0;
      offscreenCanvasRef.current = null;
    }
    setPairs([]);
    setActiveShot(0);
    setCountdownSeconds(null);
    setCapturePhase("idle");
  }, []);

  useEffect(() => {
    return () => {
      clearMemory();
    };
  }, [clearMemory]);

  const triggerNextShot = useCallback(() => {
    const nextShot = Math.max(pairs.length, serverCaptureCount) + 1;
    if (nextShot > 3) return;
    socketRef.current?.sendCaptureRequest(nextShot);
  }, [pairs.length, serverCaptureCount, socketRef]);

  const triggerSoloTestShot = useCallback(() => {
    const nextShot = pairs.length + 1;
    if (nextShot > 3) return;
    const captureAt = Date.now() + 3000;
    countdownHandleRef.current?.cancel();
    setCapturePhase("countdown");
    setActiveShot(nextShot);
    setCountdownSeconds(3);

    countdownHandleRef.current = scheduleCaptureCountdown({
      captureAtServerMs: captureAt,
      serverOffsetMs: 0,
      onTick: (sec) => {
        setCountdownSeconds(sec);
        playCountdownBeep(sec, muted);
        if (sec <= 2) {
          captureLocalFrame().then((b) => {
            if (!b) return;
            const list = localBurstsRef.current.get(nextShot) ?? [];
            localBurstsRef.current.set(nextShot, [...list.slice(-1), b]);
          });
        }
      },
      onCapture: async () => {
        setCountdownSeconds(null);
        setFlashActive(true);
        playShutterClick(muted);
        setTimeout(() => setFlashActive(false), 220);

        const blob = await captureLocalFrame();
        if (blob) {
          const prevBursts = localBurstsRef.current.get(nextShot) ?? [];
          localBurstsRef.current.set(nextShot, [...prevBursts.slice(-2), blob]);
          setPairs((prev) => {
            const filtered = prev.filter((p) => p.captureNumber !== nextShot);
            const next = [
              ...filtered,
              {
                captureNumber: nextShot as 1 | 2 | 3,
                hostBlob: blob,
                guestBlob: blob,
              },
            ].sort((a, b) => a.captureNumber - b.captureNumber);
            setCapturePhase(next.length >= 3 ? "completed" : "idle");
            return next;
          });
        } else {
          setCapturePhase("idle");
        }
      },
    });
  }, [captureLocalFrame, pairs.length]);

  const requestRetake = useCallback(() => {
    socketRef.current?.sendRetakeRequest();
  }, [socketRef]);

  const hostBursts = role === "host" ? localBurstsRef.current : remoteBurstsRef.current;
  const guestBursts = role === "guest" ? localBurstsRef.current : remoteBurstsRef.current;

  return {
    capturePhase,
    activeShot,
    countdownSeconds,
    flashActive,
    pairs,
    hostBursts,
    guestBursts,
    triggerNextShot,
    triggerSoloTestShot,
    requestRetake,
    handleCaptureScheduled,
    handleRemoteFrame,
    handleCaptureCompleteEvent,
    abortActiveCapture,
    clearMemory,
  };
}
