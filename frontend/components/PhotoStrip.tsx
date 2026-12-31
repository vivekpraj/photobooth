"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Clapperboard,
  Clock,
  Copy,
  Download,
  Film,
  ImageDown,
  PenTool,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  STUDIO_BACKDROPS,
  type StudioBackdropId,
} from "@/lib/backgroundSegmenter";
import { BOOTH_EDITIONS, type BoothEditionId } from "@/lib/boothModes";
import { composeBtsTimelapseReel, type BtsSample } from "@/lib/btsTimelapse";
import {
  CONSTANT_APP_SHELL,
  type DesignConfig,
  type ResolvedDesignTokens,
} from "@/lib/designConfig";
import type { LensMode } from "@/lib/fisheyeLens";
import {
  composePhotostrip,
  composeSingleFrame,
  composeStoryCard,
  downloadBlob,
  type CapturedPair,
  type DoodleStroke,
  type StripStamp,
} from "@/lib/imageComposer";
import { composeAnimatedStripGif } from "@/lib/livePhotoGif";
import { playPrintChime } from "@/lib/soundFx";

interface PhotoStripProps {
  pairs: CapturedPair[];
  hostBursts?: Map<number, Blob[]>;
  guestBursts?: Map<number, Blob[]>;
  btsSamples?: BtsSample[];
  design: DesignConfig;
  tokens: ResolvedDesignTokens;
  edition?: BoothEditionId;
  onEditionChange?: (edition: BoothEditionId) => void;
  backdrop?: StudioBackdropId;
  onBackdropChange?: (backdrop: StudioBackdropId) => void;
  lensMode?: LensMode;
  storyTag?: string | null;
  muted?: boolean;
  strokes: DoodleStroke[];
  stamps: StripStamp[];
  onCommitStroke: (stroke: DoodleStroke) => void;
  onAddStamp: (stamp: StripStamp) => void;
  onUndoCoop: () => void;
  onClearCoop: () => void;
  timezoneBadge: string | null;
  showTimezoneBadge: boolean;
  onToggleTimezoneBadge: () => void;
  coopConnected: boolean;
  onRetake: () => void;
}

const PEN_COLORS = [
  { label: "Cream", hex: "#efe9de" },
  { label: "Amber", hex: "#e5853b" },
  { label: "Pink", hex: "#ff4db8" },
  { label: "Mint", hex: "#4cc38a" },
  { label: "Ink", hex: "#161513" },
];

const QUICK_STAMPS: Array<{
  text: string;
  style: StripStamp["style"];
}> = [
  { text: "← stole my hoodie", style: "bubble" },
  { text: "miss u ♡", style: "y2k" },
  { text: "main character", style: "pill" },
  { text: "3am calls", style: "bubble" },
  { text: "★ BFF ★", style: "y2k" },
  { text: "100% real", style: "pill" },
];

type DockTab = "style" | "coop" | "share";

export function PhotoStrip({
  pairs,
  hostBursts,
  guestBursts,
  btsSamples = [],
  design,
  tokens,
  edition = "standard",
  onEditionChange,
  backdrop = "none",
  onBackdropChange,
  lensMode = "standard",
  storyTag = null,
  muted = false,
  strokes,
  stamps,
  onCommitStroke,
  onAddStamp,
  onUndoCoop,
  onClearCoop,
  timezoneBadge,
  showTimezoneBadge,
  onToggleTimezoneBadge,
  coopConnected,
  onRetake,
}: PhotoStripProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [encodingGif, setEncodingGif] = useState(false);
  const [encodingReel, setEncodingReel] = useState(false);
  const [developingReveal, setDevelopingReveal] = useState(true);
  const [copiedImg, setCopiedImg] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dockTab, setDockTab] = useState<DockTab>("coop");

  // Co-Op Doodle & Stamp Jam state
  const [drawMode, setDrawMode] = useState(false);
  const [neonGlow, setNeonGlow] = useState(true);
  const [penColor, setPenColor] = useState("#ff4db8");
  const [activeStampPreset, setActiveStampPreset] = useState<{
    text: string;
    style: StripStamp["style"];
  } | null>(null);
  const activeStrokeRef = useRef<DoodleStroke | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);

  const activeTimezone = showTimezoneBadge ? timezoneBadge : null;

  useEffect(() => {
    if (pairs.length !== 3) return;
    let active = true;
    let currentUrl: string | null = null;

    setRendering(true);
    setError(null);
    composePhotostrip({
      pairs,
      design,
      exportType: "image/png",
      edition,
      backdrop,
      lensMode,
      stamps,
      timezoneBadge: activeTimezone,
    })
      .then((blob) => {
        if (!active) return;
        currentUrl = URL.createObjectURL(blob);
        setPreviewUrl(currentUrl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to compose strip");
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
    };
  }, [pairs, design, edition, backdrop, lensMode, stamps, activeTimezone]);

  useEffect(() => {
    setDevelopingReveal(true);
    playPrintChime(muted);
    const t = setTimeout(() => setDevelopingReveal(false), 1050);
    return () => clearTimeout(t);
  }, [pairs.length, muted]);

  const redrawOverlayCanvas = useCallback(() => {
    const canvas = drawCanvasRef.current;
    const img = previewImgRef.current;
    const box = previewBoxRef.current;
    if (!canvas || !img || !box) return;

    const imgRect = img.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const w = Math.round(imgRect.width);
    const h = Math.round(imgRect.height);
    if (w === 0 || h === 0) return;

    canvas.style.left = `${Math.round(imgRect.left - boxRect.left)}px`;
    canvas.style.top = `${Math.round(imgRect.top - boxRect.top)}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const all = activeStrokeRef.current
      ? [...strokes, activeStrokeRef.current]
      : strokes;
    for (const s of all) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width * (w / 400);
      if (s.glow) {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 10 * (w / 400);
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.beginPath();
      ctx.moveTo(s.points[0].nx * w, s.points[0].ny * h);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].nx * w, s.points[i].ny * h);
      }
      ctx.stroke();
    }
  }, [strokes]);

  useEffect(() => {
    redrawOverlayCanvas();
    const img = previewImgRef.current;
    if (!img || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => redrawOverlayCanvas());
    ro.observe(img);
    return () => ro.disconnect();
  }, [redrawOverlayCanvas, previewUrl, drawMode]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      nx: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      ny: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);
    if (activeStampPreset) {
      const stamp: StripStamp = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: activeStampPreset.text,
        style: activeStampPreset.style,
        nx: pt.nx,
        ny: pt.ny,
        rotation: (Math.random() - 0.5) * 0.16,
      };
      onAddStamp(stamp);
      setActiveStampPreset(null);
      return;
    }
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activeStrokeRef.current = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      color: penColor,
      width: 4,
      glow: neonGlow,
      points: [pt],
    };
    redrawOverlayCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode || !activeStrokeRef.current) return;
    activeStrokeRef.current.points.push(getNormalizedPoint(e));
    redrawOverlayCanvas();
  };

  const handlePointerUp = () => {
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 1) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      onCommitStroke(finished);
    } else {
      activeStrokeRef.current = null;
    }
  };

  const handleQuickDropStamp = (preset: {
    text: string;
    style: StripStamp["style"];
  }) => {
    const idx = stamps.length;
    const nySpots = [0.28, 0.52, 0.74, 0.38, 0.62];
    const nxOffsets = [-0.05, 0.04, -0.02, 0.05, 0];
    const rotations = [-0.08, 0.06, -0.04, 0.07, 0.02];
    const stamp: StripStamp = {
      id: `stamp-${idx}-${preset.text}`,
      text: preset.text,
      style: preset.style,
      nx: 0.5 + nxOffsets[idx % nxOffsets.length],
      ny: nySpots[idx % nySpots.length],
      rotation: rotations[idx % rotations.length],
    };
    onAddStamp(stamp);
  };

  const handleDownload = async (format: "image/png" | "image/jpeg") => {
    const blob = await composePhotostrip({
      pairs,
      design,
      exportType: format,
      edition,
      backdrop,
      lensMode,
      strokes,
      stamps,
      timezoneBadge: activeTimezone,
    });
    const ext = format === "image/png" ? "png" : "jpg";
    downloadBlob(blob, `dualbooth-${design.photostrip_format}.${ext}`);
  };

  const handleDownloadGif = async () => {
    setEncodingGif(true);
    setError(null);
    try {
      const gifBlob = await composeAnimatedStripGif({
        pairs,
        hostBursts,
        guestBursts,
        design,
      });
      downloadBlob(gifBlob, `dualbooth-live-${design.photostrip_format}.gif`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to encode GIF");
    } finally {
      setEncodingGif(false);
    }
  };

  const handleDownloadBtsReel = async () => {
    setEncodingReel(true);
    setError(null);
    try {
      const res = await composeBtsTimelapseReel({
        samples: btsSamples,
        pairs,
        design,
        edition,
        backdrop,
        lensMode,
        strokes,
        stamps,
        timezoneBadge: activeTimezone,
      });
      downloadBlob(res.blob, `dualbooth-bts-reel.${res.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to encode BTS Timelapse Reel"
      );
    } finally {
      setEncodingReel(false);
    }
  };

  const handleDownloadSingle = async (pair: CapturedPair) => {
    const blob = await composeSingleFrame({
      pair,
      design,
      backdrop,
      lensMode,
      exportType: "image/png",
    });
    downloadBlob(blob, `dualbooth-shot-0${pair.captureNumber}.png`);
  };

  const handleDownloadStory = async () => {
    setError(null);
    try {
      const blob = await composeStoryCard({
        pairs,
        design,
        edition,
        backdrop,
        lensMode,
        strokes,
        stamps,
        timezoneBadge: activeTimezone,
        tag: storyTag,
      });
      downloadBlob(blob, `dualbooth-story-9x16.png`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to compose story card"
      );
    }
  };

  const handleNativeShare = async () => {
    setShareNote(null);
    try {
      const blob = await composePhotostrip({
        pairs,
        design,
        exportType: "image/png",
        edition,
        backdrop,
        lensMode,
        strokes,
        stamps,
        timezoneBadge: activeTimezone,
      });
      const file = new File(
        [blob],
        `dualbooth-${design.photostrip_format}.png`,
        { type: "image/png" }
      );
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "DualBooth strip",
          text: "Shot together on DualBooth",
        });
      } else if (navigator.share) {
        await navigator.share({
          title: "DualBooth",
          text: "Shot together on DualBooth",
          url: window.location.origin,
        });
      } else {
        setShareNote("Native share unavailable here. Use Copy image or Download");
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const handleCopyImage = async () => {
    setShareNote(null);
    try {
      const blob = await composePhotostrip({
        pairs,
        design,
        exportType: "image/png",
        edition,
        backdrop,
        lensMode,
        strokes,
        stamps,
        timezoneBadge: activeTimezone,
      });
      if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setCopiedImg(true);
        setTimeout(() => setCopiedImg(false), 2200);
      } else {
        setShareNote("Clipboard image copy not supported in this browser");
      }
    } catch {
      setShareNote("Could not copy image to clipboard");
    }
  };

  const shareText = encodeURIComponent(
    "Shot a synchronized photostrip on DualBooth"
  );
  const shareUrl =
    typeof window !== "undefined"
      ? encodeURIComponent(window.location.origin)
      : "";

  const hasCoopItems = strokes.length > 0 || stamps.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden">
      {/* Top Export Action Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[#efe9de]">
            {tokens.theme.name} · {tokens.format.name}
          </span>
          {developingReveal && (
            <span className="rounded-md border border-[#efe9de]/[0.08] bg-[#262421] px-2 py-0.5 font-mono text-[11px] text-[#e5853b]">
              Printing
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => handleDownload("image/png")}
            disabled={rendering}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
            PNG
          </button>
          <button
            type="button"
            onClick={() => handleDownload("image/jpeg")}
            disabled={rendering}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
            JPEG
          </button>
          <button
            type="button"
            onClick={handleDownloadBtsReel}
            disabled={rendering || encodingReel}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Clapperboard className="h-3.5 w-3.5 text-[#e5853b]" strokeWidth={1.5} />
            {encodingReel ? "Rendering..." : "BTS Reel"}
          </button>
          <button
            type="button"
            onClick={handleDownloadGif}
            disabled={rendering || encodingGif}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Film className="h-3.5 w-3.5" strokeWidth={1.5} />
            {encodingGif ? "Encoding..." : "Live GIF"}
          </button>
          <button
            type="button"
            onClick={handleDownloadStory}
            disabled={rendering}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
            Story 9:16
          </button>
          <button
            type="button"
            onClick={onRetake}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
            Retake
          </button>
        </div>
      </div>

      {error && (
        <div className="shrink-0 rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#e5484d]">
          {error}
        </div>
      )}

      {/* Printer Slot + Auto-Fit Strip Preview + Co-Op Canvas Overlay */}
      <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[#efe9de]/[0.08] bg-[#12110f] p-3 overflow-hidden">
        <div className="mx-auto mb-2 h-2 w-48 shrink-0 rounded-md border border-[#efe9de]/[0.08] bg-[#0a0908]" />
        <div
          ref={previewBoxRef}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        >
          {previewUrl ? (
            <>
              <motion.img
                ref={previewImgRef}
                key={previewUrl}
                src={previewUrl}
                alt="Composed DualBooth photostrip"
                onLoad={redrawOverlayCanvas}
                initial={
                  developingReveal
                    ? { y: "-80%", opacity: 0.35 }
                    : { opacity: 0.9 }
                }
                animate={{ y: "0%", opacity: 1 }}
                transition={{
                  duration: developingReveal ? 0.9 : 0.2,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="max-h-full max-w-full w-auto h-auto select-none rounded-lg object-contain shadow-[0_16px_40px_rgba(0,0,0,0.65)]"
              />
              <canvas
                ref={drawCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`absolute rounded-lg touch-none ${
                  drawMode || activeStampPreset
                    ? "cursor-crosshair pointer-events-auto"
                    : "pointer-events-none"
                }`}
              />
            </>
          ) : (
            <div className="text-sm text-[#8a847a]">
              {rendering ? "Developing strip" : "Preparing preview"}
            </div>
          )}
        </div>
      </div>

      {/* Compact Tabbed Studio Dock (No Vertical Overflow) */}
      <div className={`shrink-0 space-y-2 rounded-xl p-2.5 ${CONSTANT_APP_SHELL.surfaceClass}`}>
        <div className="flex items-center justify-between gap-2 border-b border-[#efe9de]/[0.08] pb-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "coop", label: coopConnected ? "Co-Op Jam · Live" : "Co-Op Jam" },
                { id: "style", label: "Edition & Backdrop" },
                { id: "share", label: "Share & Shots" },
              ] as Array<{ id: DockTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDockTab(t.id)}
                className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                  dockTab === t.id
                    ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/60"
                    : "text-[#aaa398] hover:text-[#efe9de]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {timezoneBadge && (
            <button
              type="button"
              onClick={onToggleTimezoneBadge}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-mono transition-colors ${
                showTimezoneBadge
                  ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/60"
                  : "bg-[#161513] text-[#8a847a] border border-[#efe9de]/[0.08]"
              }`}
              title="Toggle Split-Timezone Seam Badge"
            >
              <Clock className="h-3 w-3" strokeWidth={1.5} />
              {showTimezoneBadge ? "TZ Badge On" : "TZ Badge Off"}
            </button>
          )}
        </div>

        {dockTab === "coop" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveStampPreset(null);
                  setDrawMode((v) => !v);
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                  drawMode
                    ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/70"
                    : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                }`}
              >
                <PenTool className="h-3.5 w-3.5" strokeWidth={1.5} />
                {drawMode ? "Co-Op Pen On" : "Co-Op Pen"}
              </button>

              <button
                type="button"
                onClick={() => setNeonGlow((v) => !v)}
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs transition-colors ${
                  neonGlow
                    ? "bg-[#262421] text-[#ff4db8] border border-[#ff4db8]/60"
                    : "bg-[#161513] text-[#8a847a] border border-[#efe9de]/[0.08]"
                }`}
              >
                <Sparkles className="h-3 w-3" strokeWidth={1.5} />
                Neon
              </button>

              <div className="flex items-center gap-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={`Pen color ${c.label}`}
                    onClick={() => {
                      setPenColor(c.hex);
                      setActiveStampPreset(null);
                      setDrawMode(true);
                    }}
                    className={`h-5 w-5 rounded-full border transition-transform ${
                      penColor === c.hex && drawMode
                        ? "scale-110 border-[#e5853b]"
                        : "border-[#efe9de]/30"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndoCoop}
                  disabled={!hasCoopItems}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-2 text-xs text-[#aaa398] hover:text-[#efe9de] disabled:opacity-40"
                >
                  <Undo2 className="h-3 w-3" strokeWidth={1.5} />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={onClearCoop}
                  disabled={!hasCoopItems}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-2 text-xs text-[#aaa398] hover:text-[#efe9de] disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                  Clear
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#8a847a]">Tap stamp:</span>
              {QUICK_STAMPS.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  onClick={() => handleQuickDropStamp(s)}
                  className="h-6 rounded-full border border-[#efe9de]/15 bg-[#161513] px-2.5 text-[11px] font-medium text-[#efe9de] hover:border-[#e5853b]/70"
                >
                  {s.text}
                </button>
              ))}
            </div>
          </div>
        )}

        {dockTab === "style" && (
          <div className="space-y-2">
            {onEditionChange && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-14 text-[11px] text-[#8a847a]">Edition</span>
                {BOOTH_EDITIONS.map((ed) => (
                  <button
                    key={ed.id}
                    type="button"
                    onClick={() => onEditionChange(ed.id)}
                    className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                      edition === ed.id
                        ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70"
                        : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                    }`}
                  >
                    {ed.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-14 text-[11px] text-[#8a847a]">Backdrop</span>
              {STUDIO_BACKDROPS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => onBackdropChange?.(bg.id)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                    backdrop === bg.id
                      ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70"
                      : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-[#efe9de]/30"
                    style={{ backgroundColor: bg.swatch }}
                  />
                  {bg.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {dockTab === "share" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                >
                  <Share2 className="h-3.5 w-3.5 text-[#aaa398]" strokeWidth={1.5} />
                  Share sheet
                </button>
                <button
                  type="button"
                  onClick={handleCopyImage}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                >
                  {copiedImg ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#4cc38a]" strokeWidth={1.5} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[#aaa398]" strokeWidth={1.5} />
                      Copy image
                    </>
                  )}
                </button>
                <a
                  href={`https://wa.me/?text=${shareText}%20${shareUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex h-7 items-center rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                >
                  WhatsApp
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=${shareText}&url=${shareUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex h-7 items-center rounded-lg px-2.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                >
                  X
                </a>
              </div>

              <div className="flex gap-1.5">
                {pairs.map((pair) => (
                  <button
                    key={pair.captureNumber}
                    type="button"
                    onClick={() => handleDownloadSingle(pair)}
                    className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs tabular-nums transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
                  >
                    <ImageDown className="h-3 w-3 text-[#aaa398]" strokeWidth={1.5} />
                    Shot {pair.captureNumber}
                  </button>
                ))}
              </div>
            </div>
            {shareNote && <p className="text-[11px] text-[#e5853b]">{shareNote}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
