import { applyPalette, GIFEncoder, quantize } from "gifenc";
import type { StudioBackdropId } from "./backgroundSegmenter";
import type { BoothEditionId } from "./boothModes";
import type { DesignConfig } from "./designConfig";
import { renderFisheyeFlash, type LensMode } from "./fisheyeLens";
import {
  composePhotostrip,
  type CapturedPair,
  type DoodleStroke,
  type StripStamp,
} from "./imageComposer";

export interface BtsSample {
  shotNumber: number;
  timestampMs: number;
  hostCanvas: HTMLCanvasElement;
  guestCanvas: HTMLCanvasElement;
}

export interface BtsReelResult {
  blob: Blob;
  ext: "mp4" | "webm" | "gif";
  mimeType: string;
}

async function blobToImg(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to decode strip image"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pickSupportedRecorderMime(): {
  mimeType: string;
  ext: "mp4" | "webm";
} | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/mp4;codecs=avc1", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported !== "function" ||
      MediaRecorder.isTypeSupported(c.mimeType)
    ) {
      return c;
    }
  }
  return null;
}

function drawBtsFrame(
  ctx: CanvasRenderingContext2D,
  sample: BtsSample,
  width: number,
  height: number,
  lensMode: LensMode,
  filterCss: string,
  fxTemp: HTMLCanvasElement
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#1c1a18");
  grad.addColorStop(0.5, "#161513");
  grad.addColorStop(1, "#12110f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Top HUD
  ctx.fillStyle = "#e5853b";
  ctx.beginPath();
  ctx.arc(46, 86, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#efe9de";
  ctx.font = "600 22px monospace";
  ctx.textAlign = "left";
  ctx.fillText("BTS · 3.5X TIMELAPSE", 66, 94);

  ctx.fillStyle = "#aaa398";
  ctx.textAlign = "right";
  ctx.fillText(`SHOT 0${sample.shotNumber}/03`, width - 40, 94);

  // Dual side-by-side panels centered
  const pad = 28;
  const gap = 12;
  const cellW = Math.floor((width - pad * 2 - gap) / 2);
  const cellH = Math.round(cellW / (4 / 3));
  const y = Math.round((height - cellH) / 2);

  const drawPanel = (src: HTMLCanvasElement, dx: number) => {
    let drawSrc: HTMLCanvasElement = src;
    if (lensMode === "fisheye_flash") {
      fxTemp.width = src.width;
      fxTemp.height = src.height;
      if (renderFisheyeFlash(src, fxTemp, { mirror: false })) {
        drawSrc = fxTemp;
      }
    }
    ctx.save();
    ctx.filter = filterCss;
    ctx.drawImage(drawSrc, dx, y, cellW, cellH);
    ctx.filter = "none";
    ctx.strokeStyle = "rgba(239, 233, 222, 0.14)";
    ctx.lineWidth = 2;
    ctx.strokeRect(dx, y, cellW, cellH);
    ctx.restore();
  };

  drawPanel(sample.hostCanvas, pad);
  drawPanel(sample.guestCanvas, pad + cellW + gap);

  ctx.fillStyle = "#8a847a";
  ctx.font = "500 18px monospace";
  ctx.textAlign = "center";
  ctx.fillText("DUALBOOTH · LIVE SCRAMBLE", width / 2, height - 80);
}

function drawFinalStripFreeze(
  ctx: CanvasRenderingContext2D,
  stripImg: HTMLImageElement,
  width: number,
  height: number,
  flashAlpha: number
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#1c1a18");
  grad.addColorStop(0.5, "#161513");
  grad.addColorStop(1, "#12110f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const maxW = width - 110;
  const maxH = height - 220;
  const scale = Math.min(maxW / stripImg.width, maxH / stripImg.height);
  const drawW = Math.round(stripImg.width * scale);
  const drawH = Math.round(stripImg.height * scale);
  const dx = Math.round((width - drawW) / 2);
  const dy = Math.round((height - drawH) / 2) - 16;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 32;
  ctx.drawImage(stripImg, dx, dy, drawW, drawH);
  ctx.restore();

  ctx.fillStyle = "#aaa398";
  ctx.font = "600 20px monospace";
  ctx.textAlign = "center";
  ctx.fillText("DUALBOOTH · FINAL CUT", width / 2, height - 74);

  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
    ctx.fillRect(0, 0, width, height);
  }
}

export async function composeBtsTimelapseReel(params: {
  samples: BtsSample[];
  pairs: CapturedPair[];
  design: DesignConfig;
  edition?: BoothEditionId;
  backdrop?: StudioBackdropId;
  lensMode?: LensMode;
  strokes?: DoodleStroke[];
  stamps?: StripStamp[];
  timezoneBadge?: string | null;
}): Promise<BtsReelResult> {
  const {
    samples,
    pairs,
    design,
    edition = "standard",
    backdrop = "none",
    lensMode = "standard",
    strokes = [],
    stamps = [],
    timezoneBadge = null,
  } = params;

  const stripBlob = await composePhotostrip({
    pairs,
    design,
    exportType: "image/png",
    edition,
    backdrop,
    lensMode,
    strokes,
    stamps,
    timezoneBadge,
  });
  const stripImg = await blobToImg(stripBlob);

  const width = 720;
  const height = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const fxTemp = document.createElement("canvas");
  const filterCss = "none";

  const recorderChoice = pickSupportedRecorderMime();
  if (
    recorderChoice &&
    typeof canvas.captureStream === "function"
  ) {
    const stream = canvas.captureStream(30);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: recorderChoice.mimeType,
      videoBitsPerSecond: 2_800_000,
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorderChoice.mimeType });
        if (blob.size === 0) {
          reject(new Error("Recorded BTS reel was empty"));
        } else {
          resolve(blob);
        }
      };
      recorder.onerror = () => reject(new Error("MediaRecorder failed"));
    });

    recorder.start();

    // Evenly sample across the entire session (Shot 1 -> Shot 2 -> Shot 3)
    const maxFrames = 75;
    const activeSamples =
      samples.length <= maxFrames
        ? samples
        : Array.from({ length: maxFrames }, (_, idx) => {
            const srcIdx = Math.floor((idx * (samples.length - 1)) / (maxFrames - 1));
            return samples[srcIdx];
          });
    const frameMs = 70; // ~14fps crisp timelapse across all 3 shots
    for (const sample of activeSamples) {
      drawBtsFrame(ctx, sample, width, height, lensMode, filterCss, fxTemp);
      await new Promise((r) => setTimeout(r, frameMs));
    }

    // White flashbang transition into final freeze-frame
    const flashSteps = [0.95, 0.72, 0.45, 0.2, 0];
    for (const alpha of flashSteps) {
      drawFinalStripFreeze(ctx, stripImg, width, height, alpha);
      await new Promise((r) => setTimeout(r, 60));
    }

    // Hold final composed strip for 2.0s (redraw periodically so captureStream(30) emits frames)
    for (let i = 0; i < 20; i++) {
      drawFinalStripFreeze(ctx, stripImg, width, height, 0);
      await new Promise((r) => setTimeout(r, 100));
    }

    recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
    const blob = await donePromise;
    return {
      blob,
      ext: recorderChoice.ext,
      mimeType: recorderChoice.mimeType,
    };
  }

  // Fallback to 9:16 GIF via gifenc if MediaRecorder is unavailable
  const gifW = 360;
  const gifH = 640;
  canvas.width = gifW;
  canvas.height = gifH;
  const gif = GIFEncoder();
  const pushGifFrame = (delayMs: number) => {
    const imgData = ctx.getImageData(0, 0, gifW, gifH).data;
    const palette = quantize(imgData, 128);
    const index = applyPalette(imgData, palette);
    gif.writeFrame(index, gifW, gifH, { palette, delay: delayMs });
  };

  const sampled = samples.filter((_, i) => i % 2 === 0).slice(-24);
  for (const s of sampled) {
    drawBtsFrame(ctx, s, gifW, gifH, lensMode, filterCss, fxTemp);
    pushGifFrame(80);
  }
  drawFinalStripFreeze(ctx, stripImg, gifW, gifH, 0.85);
  pushGifFrame(90);
  drawFinalStripFreeze(ctx, stripImg, gifW, gifH, 0);
  pushGifFrame(1400);
  gif.finish();

  const bytes = gif.bytes();
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: "image/gif" }),
    ext: "gif",
    mimeType: "image/gif",
  };
}
