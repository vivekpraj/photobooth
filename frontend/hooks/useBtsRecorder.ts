"use client";

import { useCallback, useEffect, useRef } from "react";
import type { ParticipantRole } from "@/lib/api";
import type { BtsSample } from "@/lib/btsTimelapse";

const MAX_SAMPLES = 180;

export function useBtsRecorder(params: {
  active: boolean;
  shotNumber: number;
  role: ParticipantRole | null;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  soloTestMode: boolean;
}) {
  const { active, shotNumber, role, localVideoRef, remoteVideoRef, soloTestMode } =
    params;
  const samplesRef = useRef<BtsSample[]>([]);

  const snapVideoToCanvas = useCallback(
    (video: HTMLVideoElement | null): HTMLCanvasElement | null => {
      if (!video || video.readyState < 2 || video.videoWidth === 0) return null;
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 240;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.save();
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, c.width, c.height);
      ctx.restore();
      return c;
    },
    []
  );

  useEffect(() => {
    if (!active || !role) return;
    const timer = window.setInterval(() => {
      const localC = snapVideoToCanvas(localVideoRef.current);
      if (!localC) return;
      const remoteC = soloTestMode
        ? localC
        : snapVideoToCanvas(remoteVideoRef.current) ?? localC;

      const hostCanvas = role === "host" ? localC : remoteC;
      const guestCanvas = role === "guest" ? localC : remoteC;

      samplesRef.current = [
        ...samplesRef.current.slice(-(MAX_SAMPLES - 1)),
        {
          shotNumber: Math.max(1, Math.min(3, shotNumber)),
          timestampMs: Date.now(),
          hostCanvas,
          guestCanvas,
        },
      ];
    }, 220);

    return () => {
      window.clearInterval(timer);
    };
  }, [active, shotNumber, role, localVideoRef, remoteVideoRef, soloTestMode, snapVideoToCanvas]);

  const clearSamples = useCallback(() => {
    samplesRef.current = [];
  }, []);

  const getSamples = useCallback(() => samplesRef.current, []);

  return {
    getSamples,
    clearSamples,
  };
}
