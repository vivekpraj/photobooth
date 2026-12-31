"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  Copy,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { getRoom, joinRoom, type RoomDetailResponse } from "@/lib/api";
import { CONSTANT_APP_SHELL } from "@/lib/designConfig";
import { useCamera } from "@/hooks/useCamera";

function JoinBoothContent() {
  const params = useParams<{ roomId: string }>();
  const roomId = params?.roomId ?? "";
  const router = useRouter();
  const { webViewApp, startCamera, stopCamera } = useCamera();

  const [roomInfo, setRoomInfo] = useState<RoomDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (!roomId) return;
    let active = true;
    setLoading(true);
    getRoom(roomId)
      .then((info) => {
        if (!active) return;
        setRoomInfo(info);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "This booth room could not be found or has expired"
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [roomId]);

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleJoin = async () => {
    setJoining(true);
    setError(null);
    try {
      const stream = await startCamera();
      if (!stream) {
        setJoining(false);
        setError(
          "Front camera permission is required to join the booth"
        );
        return;
      }

      const storedRaw = sessionStorage.getItem(`dualbooth_session_${roomId}`);
      let existingSessionId: string | null = null;
      if (storedRaw) {
        try {
          existingSessionId = JSON.parse(storedRaw).session_id ?? null;
        } catch {
          existingSessionId = null;
        }
      }

      const joined = await joinRoom(roomId, existingSessionId);
      stopCamera();

      sessionStorage.setItem(
        `dualbooth_session_${roomId}`,
        JSON.stringify({
          role: joined.role,
          session_id: joined.session_id,
          design: joined.design,
        })
      );
      router.push(`/booth/${roomId}`);
    } catch (err) {
      stopCamera();
      const apiErr = err as Error & { status?: number; code?: string };
      if (apiErr.status === 409 || apiErr.code === "room_full") {
        setError("This room is full (maximum 2 participants)");
      } else {
        setError(apiErr.message || "Could not join room");
      }
      setJoining(false);
    }
  };

  return (
    <main className={`flex h-dvh items-center justify-center overflow-hidden ${CONSTANT_APP_SHELL.shellClass}`}>
      <div className="mx-auto flex w-full max-w-lg flex-col px-6 py-4">
        <div className={`rounded-2xl p-6 sm:p-8 ${CONSTANT_APP_SHELL.surfaceClass}`}>
          <div className="mb-4 flex items-center justify-between">
            <span className="font-mono text-xs text-[#8a847a]">
              Room {roomId}
            </span>
          </div>

          <h1 className="text-2xl font-medium tracking-tight text-[#efe9de]">
            Join DualBooth
          </h1>

          {webViewApp && (
            <div className="mt-4 rounded-xl border border-[#e5853b]/40 bg-[#262421] p-4 text-xs text-[#efe9de]">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5853b]" strokeWidth={1.5} />
                <div>
                  <p className="font-medium">
                    Open in Safari or Chrome ({webViewApp} detected)
                  </p>
                  <p className="mt-1 text-[#aaa398]">
                    In-app browsers block camera access. Open this link in your
                    system browser or copy it below.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={`mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                  >
                    {copiedUrl ? (
                      "Copied"
                    ) : (
                      <>
                        <Copy className="h-4 w-4" strokeWidth={1.5} />
                        Copy room link
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-[#aaa398]">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
              Checking room availability
            </div>
          ) : error && !roomInfo ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 p-3 text-xs text-[#e5484d]">
                {error}
              </div>
              <Link
                href="/create"
                className={`inline-flex h-10 items-center justify-center rounded-lg px-4 text-xs ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
              >
                Create a new booth
              </Link>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <p className="text-sm text-[#aaa398]">
                Your partner is waiting. Allow front camera access to join the
                side-by-side booth.
              </p>

              <div className="flex items-start gap-2.5 rounded-xl border border-[#efe9de]/[0.08] bg-[#161513] p-4 text-xs">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8a847a]" strokeWidth={1.5} />
                <span className="text-[#aaa398]">
                  Photos are sent directly to your partner in this room and are
                  never stored on our servers.
                </span>
              </div>

              {error && (
                <div className="rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 p-3 text-xs text-[#e5484d]">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={joining}
                onClick={handleJoin}
                className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm transition-colors disabled:opacity-50 ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
              >
                {joining ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                    Joining booth
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" strokeWidth={1.5} />
                    Allow camera and join
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default function JoinBoothPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#161513] text-sm text-[#8a847a]">
          Loading room
        </main>
      }
    >
      <JoinBoothContent />
    </Suspense>
  );
}
