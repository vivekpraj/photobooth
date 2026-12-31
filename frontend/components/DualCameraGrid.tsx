"use client";

import type { ParticipantRole } from "@/lib/api";
import type { BoothEditionId, PoseGuideId } from "@/lib/boothModes";
import type { ResolvedDesignTokens } from "@/lib/designConfig";
import type { LensMode } from "@/lib/fisheyeLens";
import { CameraPreview } from "./CameraPreview";

interface DualCameraGridProps {
  role: ParticipantRole;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef?: React.RefObject<HTMLVideoElement | null>;
  tokens: ResolvedDesignTokens;
  flashActive: boolean;
  peerConnected: boolean;
  soloTestMode?: boolean;
  shotCount?: number;
  poseGuide?: PoseGuideId;
  boothEdition?: BoothEditionId;
  lensMode?: LensMode;
  darePrompt?: string | null;
  blindMode?: boolean;
  wavelengthWord?: string | null;
}

export function DualCameraGrid({
  role,
  localStream,
  remoteStream,
  localVideoRef,
  remoteVideoRef,
  tokens,
  flashActive,
  peerConnected,
  soloTestMode = false,
  shotCount = 0,
  poseGuide = "none",
  boothEdition = "standard",
  lensMode = "standard",
  darePrompt = null,
  blindMode = false,
  wavelengthWord = null,
}: DualCameraGridProps) {
  const leftIsLocal = role === "host";
  const leftStream = leftIsLocal
    ? localStream
    : remoteStream ?? (soloTestMode ? localStream : null);
  const rightStream = leftIsLocal
    ? remoteStream ?? (soloTestMode ? localStream : null)
    : localStream;

  const formatId = tokens.format.id;
  const isFilm = formatId === "film_negative";
  const isPolaroid = formatId === "polaroid";
  const isContact = formatId === "contact_sheet";

  const frameWrapperClass = isFilm
    ? "bg-[#0e0e10] border-2 border-zinc-800 text-amber-400 shadow-2xl"
    : isPolaroid
      ? "bg-white text-neutral-800 border border-neutral-200 shadow-[0_20px_50px_rgba(0,0,0,0.28)] pb-5 sm:pb-6"
      : `${tokens.theme.surfaceClass} ${tokens.styling.cardBorderClass}`;

  return (
    <div className={`relative mx-auto w-full max-w-3xl max-h-full overflow-hidden rounded-2xl p-2 sm:p-2.5 transition-colors ${frameWrapperClass}`}>
      {/* Mode 1: Secret Dare Prompt Banner */}
      {darePrompt && (
        <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#e5853b]/40 bg-[#262421] px-2.5 py-1 text-xs font-medium text-[#efe9de]">
          <span>
            <span className="font-mono text-[#e5853b] tabular-nums">
              Dare {Math.min(3, shotCount + 1)}/3 ·{" "}
            </span>
            {darePrompt}
          </span>
        </div>
      )}

      {/* Wavelength Sync Prompt Banner */}
      {wavelengthWord && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#efe9de]/15 bg-[#262421] px-3 py-2 text-xs font-medium text-[#efe9de]">
          <span>
            <span className="font-mono text-[#e5853b] tabular-nums">
              Wavelength {Math.min(3, shotCount + 1)}/3 ·{" "}
            </span>
            Match this vibe: {wavelengthWord}
          </span>
        </div>
      )}

      {/* Live Format Header */}
      {isFilm && (
        <div className="mb-2 flex items-center justify-between px-7 font-mono text-[11px] font-bold tracking-wider text-amber-400">
          <span>0{Math.min(3, shotCount + 1)}A · DUALBOOTH 400</span>
          <span>35MM LIVE PREVIEW</span>
        </div>
      )}

      {isContact && (
        <div className="mb-2 flex items-center justify-between px-1 font-mono text-[11px] font-semibold tracking-wider opacity-75">
          <span>CONTACT SHEET // LIVE</span>
          <span>
            #0{Math.min(3, shotCount + 1)}L · #0{Math.min(3, shotCount + 1)}R
          </span>
        </div>
      )}

      <div className="relative flex items-stretch gap-2">
        {/* Film Negative Left Sprockets */}
        {isFilm && (
          <div className="flex w-4 shrink-0 flex-col justify-around py-1 sm:w-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={`sl-${i}`}
                className="h-4 w-full rounded-[3px] bg-zinc-200/90"
              />
            ))}
          </div>
        )}

        {/* Dual Side-by-Side Cameras (always 2 columns even on portrait mobile) */}
        <div className="relative grid flex-1 grid-cols-2 gap-1.5 sm:gap-2.5">
          <div
            className={`relative overflow-hidden ${
              tokens.styling.roundedCells ? "rounded-2xl" : "rounded-md"
            } ${tokens.styling.doubleFrame ? "ring-2 ring-current/40" : ""}`}
          >
            <CameraPreview
              stream={leftStream}
              label={leftIsLocal ? "You (Host · Left)" : "Partner (Host · Left)"}
              blurred={blindMode && !leftIsLocal}
              filterCss={tokens.styling.previewFilterCss}
              lensMode={lensMode}
              videoRefExternal={leftIsLocal ? localVideoRef : remoteVideoRef}
              placeholderText={
                leftIsLocal
                  ? "Starting camera..."
                  : peerConnected
                    ? "Connecting video..."
                    : "Waiting for Host..."
              }
            />
          </div>

          <div
            className={`relative overflow-hidden ${
              tokens.styling.roundedCells ? "rounded-2xl" : "rounded-md"
            } ${tokens.styling.doubleFrame ? "ring-2 ring-current/40" : ""}`}
          >
            <CameraPreview
              stream={rightStream}
              label={
                !leftIsLocal
                  ? "You (Guest · Right)"
                  : soloTestMode && !remoteStream
                    ? "Test Partner (Solo · Right)"
                    : "Partner (Guest · Right)"
              }
              blurred={blindMode && leftIsLocal}
              filterCss={tokens.styling.previewFilterCss}
              lensMode={lensMode}
              videoRefExternal={!leftIsLocal ? localVideoRef : remoteVideoRef}
              placeholderText={
                !leftIsLocal
                  ? "Starting camera..."
                  : peerConnected
                    ? "Connecting video..."
                    : "Waiting for Guest..."
              }
            />
          </div>

          {/* Live Ring-Light & Background Rim Glow Preview */}
          {tokens.styling.rimColor && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle at 50% 45%, rgba(255,255,255,${tokens.styling.ringLightAlpha * 0.6}) 0%, transparent 52%, ${tokens.styling.rimColor} 100%)`,
              }}
            />
          )}

          {/* Live Analog Light Leak & LCD Date Preview */}
          {tokens.styling.lightLeak && (
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-orange-500/25 via-amber-400/10 to-transparent mix-blend-screen" />
          )}
          {tokens.styling.lcdTimestamp && (
            <span className="pointer-events-none absolute bottom-2 right-3 font-mono text-xs font-bold text-orange-400 drop-shadow-[0_0_6px_rgba(255,90,0,0.9)]">
              &apos;{String(new Date().getFullYear()).slice(-2)}{" "}
              {String(new Date().getMonth() + 1).padStart(2, "0")}{" "}
              {String(new Date().getDate()).padStart(2, "0")}
            </span>
          )}

          {/* Live Playful Stickers Preview */}
          {tokens.styling.stickers && (
            <>
              <span className="pointer-events-none absolute left-2 top-2 text-lg drop-shadow">
                ✦
              </span>
              <span className="pointer-events-none absolute right-2 top-2 text-lg drop-shadow">
                ♥
              </span>
            </>
          )}

          {/* Mode 2: Cross-Seam Pose Alignment Guide */}
          {poseGuide !== "none" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <svg
                viewBox="0 0 200 120"
                className="h-44 w-72 text-white/85 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] sm:h-56 sm:w-96"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeDasharray="6 4"
              >
                {poseGuide === "half_heart" && (
                  <path d="M100 96 C62 72 44 48 56 28 C66 14 88 18 100 36 C112 18 134 14 144 28 C156 48 138 72 100 96 Z" />
                )}
                {poseGuide === "high_five" && (
                  <>
                    <path d="M84 85 L84 36 C84 26 98 26 98 36 L98 85" />
                    <path d="M102 85 L102 36 C102 26 116 26 116 36 L116 85" />
                    <line x1="100" y1="15" x2="100" y2="24" />
                    <line x1="86" y1="18" x2="92" y2="25" />
                    <line x1="114" y1="18" x2="108" y2="25" />
                  </>
                )}
                {poseGuide === "cheers" && (
                  <>
                    <rect x="64" y="42" width="26" height="44" rx="5" transform="rotate(-12 77 64)" />
                    <rect x="110" y="42" width="26" height="44" rx="5" transform="rotate(12 123 64)" />
                    <path d="M94 26 L100 34 L106 26" />
                  </>
                )}
                {poseGuide === "back_to_back" && (
                  <>
                    <circle cx="80" cy="36" r="14" />
                    <path d="M62 92 C62 64 96 64 96 92" />
                    <circle cx="120" cy="36" r="14" />
                    <path d="M104 92 C104 64 138 64 138 92" />
                  </>
                )}
              </svg>
            </div>
          )}

          {/* Mode 3: Booth Edition Live HUD */}
          {boothEdition === "digicam_06" && (
            <div className="pointer-events-none absolute inset-2 flex flex-col justify-between font-mono text-xs font-medium text-[#efe9de]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[#e5484d]">
                  <span className="h-2 w-2 rounded-full bg-[#e5484d]" />
                  REC 00:0{Math.min(3, shotCount + 1)}
                </span>
                <span className="tabular-nums">ISO 800</span>
              </div>
              <div className="flex items-center justify-between text-[#aaa398]">
                <span>AF lock</span>
                <span>2006</span>
              </div>
            </div>
          )}

          {boothEdition === "magazine" && (
            <div className="pointer-events-none absolute inset-x-0 top-2 text-center font-serif text-xs font-medium tracking-[0.2em] text-[#efe9de]">
              DualBooth · Issue 01
            </div>
          )}

          {boothEdition === "receipt" && (
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-[#efe9de] px-2 py-0.5 font-mono text-xs font-medium text-[#161513] tabular-nums">
              Receipt #{shotCount + 1}
            </div>
          )}
        </div>

        {/* Film Negative Right Sprockets */}
        {isFilm && (
          <div className="flex w-4 shrink-0 flex-col justify-around py-1 sm:w-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={`sr-${i}`}
                className="h-4 w-full rounded-[3px] bg-zinc-200/90"
              />
            ))}
          </div>
        )}
      </div>

      {/* Polaroid Live Card Footer */}
      {isPolaroid && (
        <div className="mt-3 text-center font-serif text-sm italic text-neutral-600">
          {tokens.config.caption.trim()
            ? tokens.config.caption.trim()
            : `Moment 0${Math.min(3, shotCount + 1)} · Pose across the seam`}
        </div>
      )}

      {flashActive && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-white/95 transition-opacity duration-200" />
      )}
    </div>
  );
}
