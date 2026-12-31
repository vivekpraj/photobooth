"use client";

import { useEffect, useRef } from "react";
import { renderFisheyeFlash, type LensMode } from "@/lib/fisheyeLens";

interface CameraPreviewProps {
  stream: MediaStream | null;
  label: string;
  blurred?: boolean;
  filterCss?: string;
  lensMode?: LensMode;
  placeholderText?: string;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}

export function CameraPreview({
  stream,
  label,
  blurred = false,
  filterCss = "none",
  lensMode = "standard",
  placeholderText = "Waiting for camera...",
  videoRefExternal,
}: CameraPreviewProps) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = videoRefExternal ?? internalRef;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
  }, [stream, videoRef]);

  useEffect(() => {
    if (lensMode !== "fisheye_flash" || !stream || blurred) return;
    let rafId = 0;
    let active = true;

    const tick = () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = fxCanvasRef.current;
      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
        if (canvas.width !== 480 || canvas.height !== 360) {
          canvas.width = 480;
          canvas.height = 360;
        }
        renderFisheyeFlash(video, canvas, { mirror: true });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, [lensMode, stream, blurred, videoRef]);

  const showFisheyeCanvas = lensMode === "fisheye_flash" && Boolean(stream) && !blurred;

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/80">
      {stream ? (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${showFisheyeCanvas ? "opacity-0" : ""}`}
            style={{
              transform: `scaleX(-1)${blurred ? " scale(1.08)" : ""}`,
              filter: blurred
                ? `${filterCss !== "none" ? filterCss + " " : ""}blur(28px) brightness(0.55)`
                : filterCss,
            }}
          />
          {showFisheyeCanvas && (
            <canvas
              ref={fxCanvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              style={{ filter: filterCss }}
            />
          )}
          {blurred && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#12110f]/55 backdrop-blur-xl">
              <span className="rounded-lg border border-[#efe9de]/15 bg-[#12110f]/90 px-3 py-1.5 font-mono text-xs text-[#efe9de]">
                Blind mode · Hidden until 3/3
              </span>
            </div>
          )}
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-zinc-400">
          {placeholderText}
        </div>
      )}
      <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
        {label}
      </span>
    </div>
  );
}
