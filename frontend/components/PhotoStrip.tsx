"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Copy,
  Download,
  Film,
  ImageDown,
  PenTool,
  RotateCcw,
  Share2,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  STUDIO_BACKDROPS,
  type StudioBackdropId,
} from "@/lib/backgroundSegmenter";
import { BOOTH_EDITIONS, type BoothEditionId } from "@/lib/boothModes";
import {
  CONSTANT_APP_SHELL,
  type DesignConfig,
  type ResolvedDesignTokens,
} from "@/lib/designConfig";
import {
  composePhotostrip,
  composeSingleFrame,
  composeStoryCard,
  downloadBlob,
  type CapturedPair,
  type DoodleStroke,
} from "@/lib/imageComposer";
import { composeAnimatedStripGif } from "@/lib/livePhotoGif";
import { playPrintChime } from "@/lib/soundFx";

interface PhotoStripProps {
  pairs: CapturedPair[];
  hostBursts?: Map<number, Blob[]>;
  guestBursts?: Map<number, Blob[]>;
  design: DesignConfig;
  tokens: ResolvedDesignTokens;
  edition?: BoothEditionId;
  onEditionChange?: (edition: BoothEditionId) => void;
  storyTag?: string | null;
  muted?: boolean;
  onRetake: () => void;
}

const PEN_COLORS = [
  { label: "Cream", hex: "#efe9de" },
  { label: "Amber", hex: "#e5853b" },
  { label: "Crimson", hex: "#e5484d" },
  { label: "Ink", hex: "#161513" },
];

export function PhotoStrip({
  pairs,
  hostBursts,
  guestBursts,
  design,
  tokens,
  edition = "standard",
  onEditionChange,
  storyTag = null,
  muted = false,
  onRetake,
}: PhotoStripProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [encodingGif, setEncodingGif] = useState(false);
  const [developingReveal, setDevelopingReveal] = useState(true);
  const [backdrop, setBackdrop] = useState<StudioBackdropId>("none");
  const [copiedImg, setCopiedImg] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Draw & Sign on Strip state
  const [drawMode, setDrawMode] = useState(false);
  const [penColor, setPenColor] = useState("#e5853b");
  const [strokes, setStrokes] = useState<DoodleStroke[]>([]);
  const activeStrokeRef = useRef<DoodleStroke | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (pairs.length !== 3) return;
    let active = true;
    let currentUrl: string | null = null;

    setRendering(true);
    setError(null);
    composePhotostrip({ pairs, design, exportType: "image/png", edition, backdrop })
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
  }, [pairs, design, edition, backdrop]);

  useEffect(() => {
    setDevelopingReveal(true);
    playPrintChime(muted);
    const t = setTimeout(() => setDevelopingReveal(false), 1050);
    return () => clearTimeout(t);
  }, [pairs.length, muted]);

  const redrawOverlayCanvas = useCallback(() => {
    const canvas = drawCanvasRef.current;
    const img = previewImgRef.current;
    if (!canvas || !img) return;
    const w = img.clientWidth;
    const h = img.clientHeight;
    if (w === 0 || h === 0) return;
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
  }, [redrawOverlayCanvas, previewUrl, drawMode]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      nx: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      ny: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activeStrokeRef.current = {
      color: penColor,
      width: 4,
      points: [getNormalizedPoint(e)],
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
      setStrokes((prev) => [...prev, finished]);
    } else {
      activeStrokeRef.current = null;
    }
  };

  const handleDownload = async (format: "image/png" | "image/jpeg") => {
    const blob = await composePhotostrip({
      pairs,
      design,
      exportType: format,
      edition,
      backdrop,
      strokes,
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

  const handleDownloadSingle = async (pair: CapturedPair) => {
    const blob = await composeSingleFrame({
      pair,
      design,
      backdrop,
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
        strokes,
        tag: storyTag,
      });
      downloadBlob(blob, `dualbooth-story-9x16.png`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compose story card");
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
        strokes,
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
        strokes,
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

  const shareText = encodeURIComponent("Shot a synchronized photostrip on DualBooth");
  const shareUrl =
    typeof window !== "undefined" ? encodeURIComponent(window.location.origin) : "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-medium text-[#efe9de]">
            {tokens.theme.name} · {tokens.format.name}
          </span>
          {developingReveal && (
            <span className="rounded-md bg-[#262421] px-2 py-0.5 font-mono text-xs text-[#e5853b] border border-[#efe9de]/[0.08]">
              Printing
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleDownload("image/png")}
            disabled={rendering}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
          >
            <Download className="h-4 w-4" strokeWidth={1.5} />
            PNG
          </button>
          <button
            type="button"
            onClick={() => handleDownload("image/jpeg")}
            disabled={rendering}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Download className="h-4 w-4" strokeWidth={1.5} />
            JPEG
          </button>
          <button
            type="button"
            onClick={handleDownloadGif}
            disabled={rendering || encodingGif}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Film className="h-4 w-4" strokeWidth={1.5} />
            {encodingGif ? "Encoding" : "Live GIF"}
          </button>
          <button
            type="button"
            onClick={handleDownloadStory}
            disabled={rendering}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <Download className="h-4 w-4" strokeWidth={1.5} />
            Story 9:16
          </button>
          <button
            type="button"
            onClick={onRetake}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
            Retake
          </button>
        </div>
      </div>

      {/* Editions, Studio Backdrops & Draw/Sign Bar */}
      <div className={`space-y-3 rounded-xl p-4 ${CONSTANT_APP_SHELL.surfaceClass}`}>
        {onEditionChange && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-16 text-xs text-[#8a847a]">Edition</span>
            {BOOTH_EDITIONS.map((ed) => (
              <button
                key={ed.id}
                type="button"
                onClick={() => onEditionChange(ed.id)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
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

        <div className="flex flex-wrap items-center gap-2">
          <span className="w-16 text-xs text-[#8a847a]">Backdrop</span>
          {STUDIO_BACKDROPS.map((bg) => (
            <button
              key={bg.id}
              type="button"
              onClick={() => setBackdrop(bg.id)}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-medium transition-colors ${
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

        <div className="flex flex-wrap items-center gap-2 border-t border-[#efe9de]/[0.08] pt-3">
          <span className="w-16 text-xs text-[#8a847a]">Pen</span>
          <button
            type="button"
            onClick={() => setDrawMode((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
              drawMode
                ? "bg-[#262421] text-[#e5853b] border border-[#e5853b]/70"
                : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
            }`}
          >
            <PenTool className="h-3.5 w-3.5" strokeWidth={1.5} />
            {drawMode ? "Drawing on" : "Sign or draw"}
          </button>

          {drawMode && (
            <>
              <div className="flex items-center gap-1.5">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={`Pen color ${c.label}`}
                    onClick={() => setPenColor(c.hex)}
                    className={`h-6 w-6 rounded-full border transition-transform ${
                      penColor === c.hex
                        ? "scale-110 border-[#e5853b]"
                        : "border-[#efe9de]/30"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                disabled={strokes.length === 0}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-2.5 text-xs text-[#aaa398] hover:text-[#efe9de] disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                Undo
              </button>
              <button
                type="button"
                onClick={() => setStrokes([])}
                disabled={strokes.length === 0}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#efe9de]/[0.08] bg-[#161513] px-2.5 text-xs text-[#aaa398] hover:text-[#efe9de] disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 p-3 text-xs text-[#e5484d]">
          {error}
        </div>
      )}

      {/* Printer Slot + Slide-Out Reveal + Draw Canvas Overlay */}
      <div className="rounded-2xl border border-[#efe9de]/[0.08] bg-[#12110f] p-5">
        <div className="mx-auto mb-3 h-2.5 max-w-xs rounded-md border border-[#efe9de]/[0.08] bg-[#0a0908]" />
        <div className="flex justify-center overflow-hidden">
          {previewUrl ? (
            <div className="relative inline-block">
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
                className="max-h-[540px] w-auto select-none rounded-lg shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
              />
              <canvas
                ref={drawCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`absolute inset-0 h-full w-full rounded-lg touch-none ${
                  drawMode ? "cursor-crosshair pointer-events-auto" : "pointer-events-none"
                }`}
              />
            </div>
          ) : (
            <div className="py-20 text-sm text-[#8a847a]">
              {rendering ? "Developing strip" : "Preparing preview"}
            </div>
          )}
        </div>
      </div>

      {/* Share & Individual Frames */}
      <div className={`space-y-3 rounded-xl p-4 ${CONSTANT_APP_SHELL.surfaceClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[#8a847a]">Share strip</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleNativeShare}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              <Share2 className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
              Share sheet
            </button>
            <button
              type="button"
              onClick={handleCopyImage}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              {copiedImg ? (
                <>
                  <Check className="h-4 w-4 text-[#4cc38a]" strokeWidth={1.5} />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
                  Copy image
                </>
              )}
            </button>
            <a
              href={`https://wa.me/?text=${shareText}%20${shareUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-8 items-center rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              WhatsApp
            </a>
            <a
              href={`https://twitter.com/intent/tweet?text=${shareText}&url=${shareUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-8 items-center rounded-lg px-3 text-xs transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
            >
              X
            </a>
          </div>
        </div>

        {shareNote && (
          <p className="text-xs text-[#e5853b]">{shareNote}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#efe9de]/[0.08] pt-3">
          <span className="text-xs text-[#8a847a]">Individual frames</span>
          <div className="flex gap-2">
            {pairs.map((pair) => (
              <button
                key={pair.captureNumber}
                type="button"
                onClick={() => handleDownloadSingle(pair)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs tabular-nums transition-colors ${CONSTANT_APP_SHELL.buttonSecondaryClass}`}
              >
                <ImageDown className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
                Shot {pair.captureNumber}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
