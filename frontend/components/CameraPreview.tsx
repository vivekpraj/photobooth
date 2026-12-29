"use client";

import { useEffect, useRef } from "react";

interface CameraPreviewProps {
  stream: MediaStream | null;
  label: string;
  mirrored?: boolean;
  blurred?: boolean;
  filterCss?: string;
  placeholderText?: string;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}

export function CameraPreview({
  stream,
  label,
  mirrored = false,
  blurred = false,
  filterCss = "none",
  placeholderText = "Waiting for camera...",
  videoRefExternal,
}: CameraPreviewProps) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = videoRefExternal ?? internalRef;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
  }, [stream, videoRef]);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/80">
      {stream ? (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
            style={{
              transform: `${mirrored ? "scaleX(-1) " : ""}${blurred ? "scale(1.08)" : ""}`.trim() || undefined,
              filter: blurred
                ? `${filterCss !== "none" ? filterCss + " " : ""}blur(28px) brightness(0.55)`
                : filterCss,
            }}
          />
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
