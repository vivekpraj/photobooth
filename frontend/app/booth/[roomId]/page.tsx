"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Check,
  Copy,
  Info,
  LogOut,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { getRoom, type ParticipantRole } from "@/lib/api";
import {
  BOOTH_EDITIONS,
  getSecretDarePrompt,
  getWavelengthWord,
  POSE_GUIDES,
  type BoothEditionId,
  type PoseGuideId,
} from "@/lib/boothModes";
import {
  CONSTANT_APP_SHELL,
  DEFAULT_DESIGN_CONFIG,
  resolveDesignTokens,
  type DesignConfig,
} from "@/lib/designConfig";
import { useCamera } from "@/hooks/useCamera";
import { useRoom } from "@/hooks/useRoom";
import { useWebRTC } from "@/hooks/useWebRTC";
import { useCapture } from "@/hooks/useCapture";
import { DualCameraGrid } from "@/components/DualCameraGrid";
import { Countdown } from "@/components/Countdown";
import { CaptureButton } from "@/components/CaptureButton";
import { ThemeSelector } from "@/components/ThemeSelector";
import { PhotoStrip } from "@/components/PhotoStrip";

interface StoredSession {
  role: ParticipantRole;
  session_id: string;
  design?: DesignConfig;
}

function BoothRoomContent() {
  const params = useParams<{ roomId: string }>();
  const roomId = params?.roomId ?? "";
  const router = useRouter();

  const [session, setSession] = useState<StoredSession | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [showCustomizer, setShowCustomizer] = useState(false);
  const [soloTestMode, setSoloTestMode] = useState(false);
  const [dareEnabled, setDareEnabled] = useState(false);
  const [blindMode, setBlindMode] = useState(false);
  const [wavelengthEnabled, setWavelengthEnabled] = useState(false);
  const [poseGuide, setPoseGuide] = useState<PoseGuideId>("none");
  const [boothEdition, setBoothEdition] = useState<BoothEditionId>("standard");
  const [muted, setMuted] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const { stream: localStream, status: camStatus, error: camError, startCamera, stopCamera } =
    useCamera();

  useEffect(() => {
    if (!roomId) return;
    const raw = sessionStorage.getItem(`dualbooth_session_${roomId}`);
    if (!raw) {
      router.replace(`/join/${roomId}`);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as StoredSession;
      if (!parsed.role || !parsed.session_id) {
        router.replace(`/join/${roomId}`);
        return;
      }
      setSession(parsed);
    } catch {
      router.replace(`/join/${roomId}`);
    }
  }, [roomId, router]);

  useEffect(() => {
    if (!session) return;
    return () => {
      stopCamera();
    };
  }, [session, stopCamera]);

  const webrtcActionsRef = useRef<{
    initiateOffer: () => Promise<void>;
    handleOffer: (sdp: RTCSessionDescriptionInit) => Promise<void>;
    handleAnswer: (sdp: RTCSessionDescriptionInit) => Promise<void>;
    handleIceCandidate: (c: RTCIceCandidateInit) => Promise<void>;
  } | null>(null);

  const captureActionsRef = useRef<{
    handleCaptureScheduled: (num: number, at: number) => void;
    handleCaptureCompleteEvent: (count: number) => void;
    abortActiveCapture: () => void;
    clearMemory: () => void;
  } | null>(null);

  const {
    socketRef,
    wsConnected,
    roomStatus,
    peerConnected,
    setPeerConnected,
    serverCaptureCount,
    setServerCaptureCount,
    design,
    updateDesign,
    serverOffsetMs,
    wsError,
  } = useRoom({
    roomId,
    role: session?.role ?? null,
    sessionId: session?.session_id ?? null,
    initialDesign: session?.design ?? DEFAULT_DESIGN_CONFIG,
    onWsEvent: (event) => {
      if (event.type === "participant_joined" || event.type === "participant_ready") {
        if (session?.role === "host" && event.role === "guest") {
          webrtcActionsRef.current?.initiateOffer();
        }
      } else if (event.type === "offer") {
        const sdp = event.sdp ?? event.payload;
        if (sdp) webrtcActionsRef.current?.handleOffer(sdp);
      } else if (event.type === "answer") {
        const sdp = event.sdp ?? event.payload;
        if (sdp) webrtcActionsRef.current?.handleAnswer(sdp);
      } else if (event.type === "ice_candidate") {
        const c = event.candidate ?? event.payload;
        if (c) webrtcActionsRef.current?.handleIceCandidate(c);
      } else if (event.type === "capture_scheduled") {
        captureActionsRef.current?.handleCaptureScheduled(
          event.capture_number,
          event.capture_at
        );
      } else if (event.type === "capture_complete") {
        captureActionsRef.current?.handleCaptureCompleteEvent(event.capture_count);
      } else if (event.type === "participant_disconnected") {
        captureActionsRef.current?.abortActiveCapture();
      } else if (event.type === "retake_request") {
        captureActionsRef.current?.clearMemory();
      }
    },
  });

  const remoteFrameForwarderRef = useRef<(num: number, blob: Blob) => void>(
    () => {}
  );

  const {
    remoteStream,
    connectionState,
    dataChannelOpen,
    initiateOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    sendFrame,
    closePeerConnection,
  } = useWebRTC({
    role: session?.role ?? null,
    localStream,
    socketRef,
    onRemoteFrame: (num, blob) => remoteFrameForwarderRef.current(num, blob),
  });

  webrtcActionsRef.current = {
    initiateOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
  };

  const {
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
  } = useCapture({
    role: session?.role ?? null,
    localVideoRef,
    serverOffsetMs,
    serverCaptureCount,
    socketRef,
    sendFrame,
    muted,
  });

  remoteFrameForwarderRef.current = handleRemoteFrame;
  captureActionsRef.current = {
    handleCaptureScheduled,
    handleCaptureCompleteEvent,
    abortActiveCapture,
    clearMemory,
  };

  useEffect(() => {
    if (wsConnected && camStatus === "ready") {
      socketRef.current?.sendParticipantReady();
    }
  }, [wsConnected, camStatus, socketRef]);

  // Sync initial peer occupancy + capture_count for both Host and Guest
  useEffect(() => {
    if (!wsConnected || !session) return;
    getRoom(roomId)
      .then((info) => {
        setServerCaptureCount(info.capture_count);
        if (session.role === "host" && info.participants.guest) {
          setPeerConnected(true);
          webrtcActionsRef.current?.initiateOffer();
        } else if (session.role === "guest" && info.participants.host) {
          setPeerConnected(true);
        }
      })
      .catch(() => {});
  }, [wsConnected, roomId, session, setPeerConnected, setServerCaptureCount]);

  // Turn off camera when camera screen is gone (3/3 shots done) or tab is hidden
  const cameraScreenActive = Boolean(session) && pairs.length < 3;

  useEffect(() => {
    if (!session) return;
    if (pairs.length >= 3) {
      stopCamera();
    } else if (document.visibilityState === "visible") {
      startCamera();
    }
  }, [session, pairs.length, startCamera, stopCamera]);

  useEffect(() => {
    if (!session) return;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopCamera();
      } else if (cameraScreenActive) {
        startCamera();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [session, cameraScreenActive, startCamera, stopCamera]);

  const tokens = useMemo(() => resolveDesignTokens(design), [design]);

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/join/${roomId}`
      : "";

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleLeave = useCallback(() => {
    clearMemory();
    closePeerConnection();
    stopCamera();
    sessionStorage.removeItem(`dualbooth_session_${roomId}`);
    router.push("/");
  }, [clearMemory, closePeerConnection, roomId, router, stopCamera]);

  const effectivePeerConnected =
    peerConnected || connectionState === "connected" || Boolean(remoteStream);

  const statusLabel = soloTestMode
    ? "Solo Test Mode"
    : !wsConnected
      ? "Connecting..."
      : !effectivePeerConnected
        ? "Waiting for partner"
        : connectionState === "connected" && dataChannelOpen
          ? "Live"
          : connectionState === "reconnecting"
            ? "Reconnecting"
            : "Connecting";

  const canCapture = soloTestMode
    ? camStatus === "ready" && capturePhase === "idle" && pairs.length < 3
    : wsConnected &&
      effectivePeerConnected &&
      dataChannelOpen &&
      roomStatus === "ready" &&
      capturePhase === "idle" &&
      pairs.length < 3;

  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Loading booth...
      </main>
    );
  }

  return (
    <main className={`min-h-screen ${CONSTANT_APP_SHELL.shellClass}`}>
      <div className="mx-auto max-w-6xl space-y-3 px-4 py-3 sm:px-6">
        {/* Top Bar (Warm Darkroom studio chrome) */}
        <header className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5 ${CONSTANT_APP_SHELL.surfaceClass}`}>
          <div className="flex items-center gap-3">
            <span
              className={`h-2 w-2 rounded-full ${
                statusLabel === "Live" || statusLabel === "Solo Test Mode"
                  ? "bg-[#4cc38a]"
                  : "bg-[#e5853b]"
              }`}
            />
            <span className="text-sm font-medium text-[#efe9de]">
              DualBooth
            </span>
            <span className="font-mono text-xs text-[#8a847a]">
              {roomId}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#aaa398]">
              {statusLabel === "Live" ? (
                <Wifi className="h-4 w-4 text-[#4cc38a]" strokeWidth={1.5} />
              ) : (
                <WifiOff className="h-4 w-4 text-[#8a847a]" strokeWidth={1.5} />
              )}
              {statusLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {session.role === "host" && (
              <button
                type="button"
                onClick={handleCopyInvite}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-4 w-4 text-[#4cc38a]" strokeWidth={1.5} />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
                    Copy invite
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setSoloTestMode((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors ${
                soloTestMode
                  ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70 font-medium"
                  : CONSTANT_APP_SHELL.buttonSecondaryClass
              }`}
            >
              {soloTestMode ? "Solo test on" : "Test without guest"}
            </button>

            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[#8a847a]" strokeWidth={1.5} />
              ) : (
                <Volume2 className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowCustomizer((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              <SlidersHorizontal className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
              Customize
            </button>

            <button
              type="button"
              onClick={handleLeave}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              <LogOut className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
              Leave
            </button>
          </div>
        </header>

        {(camError || wsError) && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
            {camError || wsError}{" "}
            {wsError && (
              <Link href="/create" className="underline">
                Create a new room
              </Link>
            )}
          </div>
        )}

        {/* Live Camera Grid OR Side-by-Side Post-Shoot Studio */}
        {pairs.length < 3 ? (
          <div className="space-y-3">
            <div className="relative">
              <DualCameraGrid
                role={session.role}
                localStream={localStream}
                remoteStream={remoteStream}
                localVideoRef={localVideoRef}
                tokens={tokens}
                flashActive={flashActive}
                peerConnected={peerConnected}
                soloTestMode={soloTestMode}
                shotCount={pairs.length}
                poseGuide={poseGuide}
                boothEdition={boothEdition}
                blindMode={blindMode}
                darePrompt={
                  dareEnabled
                    ? getSecretDarePrompt(roomId, pairs.length + 1, session.role)
                    : null
                }
                wavelengthWord={
                  wavelengthEnabled
                    ? getWavelengthWord(roomId, pairs.length + 1)
                    : null
                }
              />
              <Countdown
                seconds={countdownSeconds}
                shotNumber={activeShot || pairs.length + 1}
                bounce={tokens.styling.bounceMotion}
              />
            </div>

            {/* Tactile Shutter + Camera Dock */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex flex-wrap items-center justify-center gap-4">
                <CaptureButton
                  tokens={tokens}
                  disabled={!canCapture}
                  isCapturing={
                    capturePhase === "countdown" || capturePhase === "transferring"
                  }
                  shotIndex={pairs.length}
                  onClick={soloTestMode ? triggerSoloTestShot : triggerNextShot}
                />

                <p className={`text-xs ${CONSTANT_APP_SHELL.mutedTextClass}`}>
                  {pairs.length === 0
                    ? soloTestMode
                      ? "Solo test active · Tap shutter to shoot 3 frames"
                      : !peerConnected
                        ? "Waiting for guest · Or tap Test without guest"
                        : "Ready for 3 synchronized shots"
                    : `${pairs.length} of 3 shots captured`}
                </p>
              </div>

              {/* Camera Dock */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18] p-1.5">
                <button
                  type="button"
                  onClick={() => setBlindMode((v) => !v)}
                  className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
                    blindMode
                      ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/70"
                      : "text-[#aaa398] hover:text-[#efe9de]"
                  }`}
                >
                  Blind mirror {blindMode ? "on" : "off"}
                </button>

                <button
                  type="button"
                  onClick={() => setWavelengthEnabled((v) => !v)}
                  className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
                    wavelengthEnabled
                      ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/70"
                      : "text-[#aaa398] hover:text-[#efe9de]"
                  }`}
                >
                  Wavelength {wavelengthEnabled ? "on" : "off"}
                </button>

                <button
                  type="button"
                  onClick={() => setDareEnabled((v) => !v)}
                  className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
                    dareEnabled
                      ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/70"
                      : "text-[#aaa398] hover:text-[#efe9de]"
                  }`}
                >
                  Dare {dareEnabled ? "on" : "off"}
                </button>

                <div className="h-4 w-px bg-[#efe9de]/10" />

                <div className="flex flex-wrap items-center gap-1">
                  {POSE_GUIDES.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setPoseGuide(g.id)}
                      className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        poseGuide === g.id
                          ? "bg-[#262421] text-[#efe9de] border border-[#efe9de]/[0.14]"
                          : "text-[#aaa398] hover:text-[#efe9de]"
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                <div className="h-4 w-px bg-[#efe9de]/10" />

                <div className="flex flex-wrap items-center gap-1">
                  {BOOTH_EDITIONS.map((ed) => (
                    <button
                      key={ed.id}
                      type="button"
                      onClick={() => setBoothEdition(ed.id)}
                      className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        boothEdition === ed.id
                          ? "bg-[#262421] text-[#efe9de] border border-[#efe9de]/[0.14]"
                          : "text-[#aaa398] hover:text-[#efe9de]"
                      }`}
                    >
                      {ed.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {showCustomizer && (
              <ThemeSelector design={design} onChange={updateDesign} />
            )}
          </div>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <PhotoStrip
              pairs={pairs}
              hostBursts={hostBursts}
              guestBursts={guestBursts}
              design={design}
              tokens={tokens}
              edition={boothEdition}
              onEditionChange={setBoothEdition}
              storyTag={
                blindMode
                  ? "Blind reveal"
                  : wavelengthEnabled
                    ? `Wavelength: ${getWavelengthWord(roomId, 3)}`
                    : null
              }
              muted={muted}
              onRetake={soloTestMode ? clearMemory : requestRetake}
            />
            <ThemeSelector design={design} onChange={updateDesign} />
          </div>
        )}

        {/* iOS FaceTime Contention Tip */}
        <footer className={`flex items-center gap-2 px-4 py-2.5 text-[11px] ${CONSTANT_APP_SHELL.mutedTextClass}`}>
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>
            Tip: On iPhone, active FaceTime video calls lock the camera from
            Safari. Use Discord, phone/WhatsApp audio, or a laptop + phone setup
            for live calls.
          </span>
        </footer>
      </div>
    </main>
  );
}

export default function BoothRoomPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
          Loading booth...
        </main>
      }
    >
      <BoothRoomContent />
    </Suspense>
  );
}
