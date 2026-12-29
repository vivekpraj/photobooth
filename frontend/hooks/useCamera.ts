"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function detectInAppWebView(userAgent?: string): string | null {
  const ua =
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/BytedanceWebview|TikTok|musical_ly/i.test(ua)) return "TikTok";
  if (/Snapchat/i.test(ua)) return "Snapchat";
  if (/FBAN|FBAV/i.test(ua)) return "Facebook";
  return null;
}

export type CameraState = "idle" | "requesting" | "ready" | "error";

export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [webViewApp, setWebViewApp] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    setWebViewApp(detectInAppWebView());
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStream(null);
    setStatus("idle");
  }, []);

  const startCamera = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError(
        "Camera access is unavailable in this browser. Please open this link in Safari or Chrome over HTTPS."
      );
      return null;
    }

    setStatus("requesting");
    setError(null);
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      streamRef.current = mediaStream;
      setStream(mediaStream);
      setStatus("ready");
      return mediaStream;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Camera permission was denied or unavailable.";
      setStatus("error");
      setError(message);
      return null;
    }
  }, []);

  useEffect(() => {
    const handlePageHide = () => {
      stopCamera();
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [stopCamera]);

  return {
    stream,
    status,
    error,
    webViewApp,
    startCamera,
    stopCamera,
  };
}
