import {
  compositeWithBackdrop,
  type StudioBackdropId,
} from "./backgroundSegmenter";
import type { BoothEditionId } from "./boothModes";
import {
  resolveDesignTokens,
  type DesignConfig,
  type VisualStylingMeta,
  type WebsiteTheme,
} from "./designConfig";
import { renderFisheyeFlash, type LensMode } from "./fisheyeLens";

export interface CapturedPair {
  captureNumber: 1 | 2 | 3;
  hostBlob: Blob;
  guestBlob: Blob;
}

export interface DoodleStroke {
  id?: string;
  color: string;
  width: number;
  glow?: boolean;
  author?: "host" | "guest";
  points: Array<{ nx: number; ny: number }>;
}

export interface StripStamp {
  id: string;
  text: string;
  nx: number;
  ny: number;
  rotation: number;
  style: "bubble" | "y2k" | "pill";
  author?: "host" | "guest";
}

function applyLensToSource(
  img: HTMLImageElement | HTMLCanvasElement,
  lensMode: LensMode
): HTMLImageElement | HTMLCanvasElement {
  if (lensMode !== "fisheye_flash") return img;
  const w =
    img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const h =
    img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  if (!w || !h) return img;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ok = renderFisheyeFlash(img, out, { mirror: false });
  return ok ? out : img;
}

export interface CropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

export function computeCenterCropRect(
  srcWidth: number,
  srcHeight: number,
  targetWidth: number,
  targetHeight: number
): CropRect {
  const srcRatio = srcWidth / Math.max(1, srcHeight);
  const targetRatio = targetWidth / Math.max(1, targetHeight);

  if (srcRatio > targetRatio) {
    const sWidth = srcHeight * targetRatio;
    const sx = (srcWidth - sWidth) / 2;
    return { sx, sy: 0, sWidth, sHeight: srcHeight };
  }
  const sHeight = srcWidth / targetRatio;
  const sy = (srcHeight - sHeight) / 2;
  return { sx: 0, sy, sWidth: srcWidth, sHeight };
}

function getPaperPalette(theme: WebsiteTheme): {
  bg: string;
  bgSecondary: string;
  cardBg: string;
  text: string;
  muted: string;
  accent: string;
} {
  switch (theme) {
    case "darkroom":
      return {
        bg: "#0e0c18",
        bgSecondary: "#1c1630",
        cardBg: "#181426",
        text: "#f4f2ff",
        muted: "#b3a9d6",
        accent: "#a78bfa",
      };
    case "retro":
      return {
        bg: "#f2e4c7",
        bgSecondary: "#e6d2aa",
        cardBg: "#fcf6e8",
        text: "#2e1d0f",
        muted: "#705338",
        accent: "#c23b22",
      };
    case "y2k":
      return {
        bg: "#fce7f3",
        bgSecondary: "#e0f2fe",
        cardBg: "#ffffff",
        text: "#1e1b4b",
        muted: "#a21caf",
        accent: "#ec4899",
      };
    case "minimal":
    default:
      return {
        bg: "#ffffff",
        bgSecondary: "#f5f5f4",
        cardBg: "#ffffff",
        text: "#171717",
        muted: "#666666",
        accent: "#171717",
      };
  }
}

async function blobToImageBitmap(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to decode captured frame"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSparkleSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + size * 0.18, cy - size * 0.18, cx + size, cy);
  ctx.quadraticCurveTo(cx + size * 0.18, cy + size * 0.18, cx, cy + size);
  ctx.quadraticCurveTo(cx - size * 0.18, cy + size * 0.18, cx - size, cy);
  ctx.quadraticCurveTo(cx - size * 0.18, cy - size * 0.18, cx, cy - size);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHeartSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.35);
  ctx.bezierCurveTo(
    cx - size,
    cy - size * 0.35,
    cx - size * 0.5,
    cy - size,
    cx,
    cy - size * 0.35
  );
  ctx.bezierCurveTo(
    cx + size * 0.5,
    cy - size,
    cx + size,
    cy - size * 0.35,
    cx,
    cy + size * 0.35
  );
  ctx.fill();
  ctx.restore();
}

function drawWashiTape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number,
  color: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(-46, -13, 92, 26);
  ctx.restore();
}

function drawStickersAroundRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rowW: number,
  rowH: number,
  rowIdx: number,
  accent: string
): void {
  const colors = [accent, "#f43f5e", "#facc15", "#38bdf8", "#a3e635"];
  const c1 = colors[rowIdx % colors.length];
  const c2 = colors[(rowIdx + 2) % colors.length];

  if (rowIdx === 0) {
    drawWashiTape(ctx, x + 32, y + 6, -0.35, "#f9a8d4");
    drawWashiTape(ctx, x + rowW - 32, y + 6, 0.35, "#7dd3fc");
  }
  drawSparkleSticker(ctx, x + 22, y + 24, 18, c1);
  drawHeartSticker(ctx, x + rowW - 24, y + rowH - 20, 20, c2);
  if (rowIdx === 1) {
    drawSparkleSticker(ctx, x + rowW / 2, y + 14, 16, "#facc15");
  }
}

function drawStyledCell(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  styling: VisualStylingMeta,
  accentColor: string,
  lcdDate: string
): void {
  const srcW = img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const srcH = img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  const crop = computeCenterCropRect(srcW, srcH, dw, dh);

  ctx.save();
  if (styling.roundedCells) {
    drawRoundedRectPath(ctx, dx, dy, dw, dh, 18);
    ctx.clip();
  }

  ctx.filter = styling.canvasFilter;
  ctx.drawImage(
    img,
    crop.sx,
    crop.sy,
    crop.sWidth,
    crop.sHeight,
    dx,
    dy,
    dw,
    dh
  );
  ctx.filter = "none";

  if (styling.ringLightAlpha > 0) {
    const ring = ctx.createRadialGradient(
      dx + dw / 2,
      dy + dh * 0.44,
      Math.min(dw, dh) * 0.08,
      dx + dw / 2,
      dy + dh * 0.44,
      Math.max(dw, dh) * 0.55
    );
    ring.addColorStop(0, `rgba(255, 255, 255, ${styling.ringLightAlpha})`);
    ring.addColorStop(0.6, `rgba(255, 255, 255, ${styling.ringLightAlpha * 0.2})`);
    ring.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = ring;
    ctx.fillRect(dx, dy, dw, dh);
    ctx.restore();
  }

  if (styling.rimColor) {
    const rim = ctx.createRadialGradient(
      dx + dw / 2,
      dy + dh * 0.45,
      Math.min(dw, dh) * 0.25,
      dx + dw / 2,
      dy + dh * 0.5,
      Math.max(dw, dh) * 0.78
    );
    rim.addColorStop(0, "rgba(0,0,0,0)");
    rim.addColorStop(1, styling.rimColor);
    ctx.fillStyle = rim;
    ctx.fillRect(dx, dy, dw, dh);
  }

  if (styling.warmTintAlpha > 0) {
    ctx.fillStyle = `rgba(255, 184, 96, ${styling.warmTintAlpha})`;
    ctx.fillRect(dx, dy, dw, dh);
  }

  if (styling.lightLeak) {
    const leak = ctx.createLinearGradient(dx, dy, dx + dw * 0.65, dy + dh * 0.65);
    leak.addColorStop(0, "rgba(255, 94, 58, 0.34)");
    leak.addColorStop(0.45, "rgba(255, 185, 70, 0.14)");
    leak.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = leak;
    ctx.fillRect(dx, dy, dw, dh);
  }

  if (styling.vignetteAlpha > 0) {
    const grad = ctx.createRadialGradient(
      dx + dw / 2,
      dy + dh / 2,
      Math.min(dw, dh) * 0.22,
      dx + dw / 2,
      dy + dh / 2,
      Math.max(dw, dh) * 0.72
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${styling.vignetteAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(dx, dy, dw, dh);
  }

  if (styling.grainAlpha > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${styling.grainAlpha * 0.5})`;
    const step = 10;
    for (let gx = dx + 2; gx < dx + dw; gx += step) {
      for (let gy = dy + 3; gy < dy + dh; gy += step) {
        if (((gx * 17 + gy * 11) % 13) < 4) {
          ctx.fillRect(gx, gy, 2, 2);
        }
      }
    }
  }

  if (styling.lcdTimestamp) {
    ctx.font = "bold 20px monospace";
    ctx.textAlign = "right";
    ctx.shadowColor = "rgba(255, 80, 0, 0.85)";
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#ff6b1a";
    ctx.fillText(lcdDate, dx + dw - 16, dy + dh - 16);
    ctx.shadowBlur = 0;
  }

  ctx.restore();

  if (styling.doubleFrame) {
    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(dx + 2, dy + 2, dw - 4, dh - 4);
    ctx.restore();
  }
}

function drawBarcode(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  width: number,
  height: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  let x = cx - width / 2;
  let i = 0;
  while (x < cx + width / 2) {
    const barW = ((i * 7 + 3) % 4) * 2 + 2;
    const gap = ((i * 5 + 2) % 3) * 2 + 2;
    if (x + barW <= cx + width / 2) {
      ctx.fillRect(x, y, barW, height);
    }
    x += barW + gap;
    i++;
  }
  ctx.restore();
}

function drawEditionOverlay(
  ctx: CanvasRenderingContext2D,
  edition: BoothEditionId,
  canvasWidth: number,
  canvasHeight: number,
  textColor: string,
  mutedColor: string
): void {
  if (edition === "standard") return;

  if (edition === "digicam_06") {
    ctx.save();
    // Camcorder viewfinder corner brackets around the whole frame
    const m = 24;
    const len = 44;
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 4;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
    // Top-right
    ctx.moveTo(canvasWidth - m - len, m); ctx.lineTo(canvasWidth - m, m); ctx.lineTo(canvasWidth - m, m + len);
    // Bottom-left
    ctx.moveTo(m, canvasHeight - m - len); ctx.lineTo(m, canvasHeight - m); ctx.lineTo(m + len, canvasHeight - m);
    // Bottom-right
    ctx.moveTo(canvasWidth - m - len, canvasHeight - m); ctx.lineTo(canvasWidth - m, canvasHeight - m); ctx.lineTo(canvasWidth - m, canvasHeight - m - len);
    ctx.stroke();

    // Top HUD bar
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(48, 14, canvasWidth - 96, 36);
    ctx.font = "bold 22px monospace";
    ctx.fillStyle = "#ef4444";
    ctx.textAlign = "left";
    ctx.fillText("● REC  00:03:24", 62, 39);
    ctx.fillStyle = "#6ee7b7";
    ctx.textAlign = "right";
    ctx.fillText("ISO 800  F2.8  [BAT 98%]", canvasWidth - 62, 39);
    ctx.restore();
    return;
  }

  if (edition === "magazine") {
    ctx.save();
    // Bold Vogue/Dazed-style masthead banner across top
    ctx.fillStyle = "rgba(220, 38, 38, 0.92)";
    ctx.fillRect(0, 0, canvasWidth, 74);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 46px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("DUALBOOTH", canvasWidth / 2, 52);

    ctx.font = "bold 16px monospace";
    ctx.textAlign = "left";
    ctx.fillText("ISSUE 01", 24, 32);
    ctx.textAlign = "right";
    ctx.fillText("VOL. 2026", canvasWidth - 24, 32);

    // Cover callout badges + barcode
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.fillRect(36, canvasHeight - 135, 340, 62);
    ctx.fillStyle = "#facc15";
    ctx.font = "bold 18px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("EXCLUSIVE FEATURE", 50, canvasHeight - 108);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Georgia, serif";
    ctx.fillText("3 UNSCRIPTED MOMENTS", 50, canvasHeight - 84);

    drawBarcode(ctx, canvasWidth - 115, canvasHeight - 122, 150, 48, textColor);
    ctx.restore();
    return;
  }

  if (edition === "receipt") {
    ctx.save();
    // Thermal receipt overlay look: top dashed header + itemized footer + full barcode
    ctx.fillStyle = "#f7f5ee";
    ctx.fillRect(0, 0, canvasWidth, 64);
    ctx.fillRect(0, canvasHeight - 150, canvasWidth, 150);

    ctx.fillStyle = "#171717";
    ctx.font = "bold 24px monospace";
    ctx.textAlign = "center";
    ctx.fillText("*** DUALBOOTH RECEIPT ***", canvasWidth / 2, 32);
    ctx.font = "16px monospace";
    ctx.fillText("------------------------------------------", canvasWidth / 2, 54);

    ctx.textAlign = "left";
    ctx.font = "bold 18px monospace";
    ctx.fillText("03 x SYNCED_MOMENTS ............... $0.00", 54, canvasHeight - 114);
    ctx.fillText("TOTAL: 1 CORE MEMORY", 54, canvasHeight - 86);

    ctx.fillStyle = mutedColor;
    drawBarcode(ctx, canvasWidth / 2, canvasHeight - 64, 320, 44, "#171717");
    ctx.restore();
  }
}

function drawDoodleStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: DoodleStroke[],
  width: number,
  height: number
): void {
  if (!strokes || strokes.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * (width / 400);
    if (stroke.glow) {
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = 10 * (width / 400);
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].nx * width, stroke.points[0].ny * height);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].nx * width, stroke.points[i].ny * height);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawStripStamps(
  ctx: CanvasRenderingContext2D,
  stamps: StripStamp[],
  width: number,
  height: number
): void {
  if (!stamps || stamps.length === 0) return;
  const scale = width / 400;
  for (const stamp of stamps) {
    ctx.save();
    ctx.translate(stamp.nx * width, stamp.ny * height);
    ctx.rotate(stamp.rotation);
    ctx.font = `700 ${Math.round(13 * scale)}px sans-serif`;
    const metrics = ctx.measureText(stamp.text);
    const padX = 11 * scale;
    const boxW = metrics.width + padX * 2;
    const boxH = 26 * scale;

    if (stamp.style === "bubble") {
      ctx.fillStyle = "#efe9de";
      ctx.strokeStyle = "#161513";
      ctx.lineWidth = 2 * scale;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 12 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#161513";
    } else if (stamp.style === "y2k") {
      ctx.fillStyle = "#ff4db8";
      ctx.shadowColor = "rgba(255, 77, 184, 0.7)";
      ctx.shadowBlur = 8 * scale;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 6 * scale);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
    } else {
      ctx.fillStyle = "rgba(22, 21, 19, 0.88)";
      ctx.strokeStyle = "#e5853b";
      ctx.lineWidth = 1.5 * scale;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#efe9de";
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stamp.text, 0, 1 * scale);
    ctx.restore();
  }
}

function drawTimezoneSeamBadge(
  ctx: CanvasRenderingContext2D,
  timezoneBadge: string | null | undefined,
  width: number,
  height: number
): void {
  if (!timezoneBadge) return;
  ctx.save();
  ctx.font = "600 18px monospace";
  const textW = ctx.measureText(timezoneBadge).width;
  const pillW = textW + 28;
  const pillH = 30;
  const x = (width - pillW) / 2;
  const y = height - 92;

  ctx.fillStyle = "rgba(18, 17, 15, 0.86)";
  ctx.strokeStyle = "rgba(229, 133, 59, 0.75)";
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#efe9de";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(timezoneBadge, width / 2, y + pillH / 2 + 1);
  ctx.restore();
}

export async function composePhotostrip(params: {
  pairs: CapturedPair[];
  design: DesignConfig;
  exportType?: "image/png" | "image/jpeg";
  edition?: BoothEditionId;
  backdrop?: StudioBackdropId;
  lensMode?: LensMode;
  strokes?: DoodleStroke[];
  stamps?: StripStamp[];
  timezoneBadge?: string | null;
}): Promise<Blob> {
  const {
    pairs,
    design,
    exportType = "image/png",
    edition = "standard",
    backdrop = "none",
    lensMode = "standard",
    strokes = [],
    stamps = [],
    timezoneBadge = null,
  } = params;
  if (pairs.length !== 3) {
    throw new Error("Exactly 3 captured pairs are required to compose a strip");
  }

  const ordered = [...pairs].sort((a, b) => a.captureNumber - b.captureNumber);
  const { config, format, styling } = resolveDesignTokens(design);
  const palette = getPaperPalette(config.website_theme);

  const decoded = await Promise.all(
    ordered.map(async (pair) => {
      const rawHost = await blobToImageBitmap(pair.hostBlob);
      const rawGuest = await blobToImageBitmap(pair.guestBlob);
      const hostImg = applyLensToSource(
        backdrop !== "none"
          ? (await compositeWithBackdrop(rawHost, backdrop)) ?? rawHost
          : rawHost,
        lensMode
      );
      const guestImg = applyLensToSource(
        backdrop !== "none"
          ? (await compositeWithBackdrop(rawGuest, backdrop)) ?? rawGuest
          : rawGuest,
        lensMode
      );
      return {
        captureNumber: pair.captureNumber,
        hostImg,
        guestImg,
      };
    })
  );

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const lcdDate = `'${String(now.getFullYear()).slice(-2)} ${String(
    now.getMonth() + 1
  ).padStart(2, "0")} ${String(now.getDate()).padStart(2, "0")}`;

  const footerLine = config.caption.trim()
    ? `${config.caption.trim()} · ${dateStr}`
    : `DUALBOOTH · ${dateStr} · CUT_03`;

  const canvas = document.createElement("canvas");
  canvas.width = format.canvasWidth;

  // Compute exact height dynamically so there is ZERO empty dead void!
  if (format.id === "classic") {
    const pad = 48;
    const colGap = 12;
    const rowGap = 24;
    const footerH = 152;
    const cellW = (canvas.width - pad * 2 - colGap) / 2;
    const cellH = Math.round(cellW / format.cellAspectRatio);
    canvas.height = pad + 3 * cellH + 2 * rowGap + footerH;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    const bgGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    bgGrad.addColorStop(0, palette.bg);
    bgGrad.addColorStop(1, palette.bgSecondary);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    decoded.forEach((pair, idx) => {
      const y = pad + idx * (cellH + rowGap);
      drawStyledCell(
        ctx,
        pair.hostImg,
        pad,
        y,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );
      drawStyledCell(
        ctx,
        pair.guestImg,
        pad + cellW + colGap,
        y,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );
      if (styling.stickers) {
        drawStickersAroundRow(
          ctx,
          pad,
          y,
          cellW * 2 + colGap,
          cellH,
          idx,
          palette.accent
        );
      }
    });

    ctx.fillStyle = palette.text;
    ctx.font = "900 38px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("DUALBOOTH", canvas.width / 2, canvas.height - 82);

    ctx.fillStyle = palette.muted;
    ctx.font = "600 22px monospace";
    ctx.fillText(footerLine, canvas.width / 2, canvas.height - 40);
  } else if (format.id === "polaroid") {
    const outerPad = 82;
    const topPad = 60;
    const cardGap = 28;
    const cardW = canvas.width - outerPad * 2;
    const innerPad = 28;
    const cellGap = 12;
    const cellW = (cardW - innerPad * 2 - cellGap) / 2;
    const cellH = Math.round(cellW / format.cellAspectRatio);
    const cardBottomMargin = 104;
    const cardH = innerPad + cellH + cardBottomMargin;
    canvas.height = topPad * 2 + 3 * cardH + 2 * cardGap;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    const bgGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    bgGrad.addColorStop(0, palette.bg);
    bgGrad.addColorStop(1, palette.bgSecondary);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tilts = [-0.03, 0.025, -0.02];

    decoded.forEach((pair, idx) => {
      const cy = topPad + idx * (cardH + cardGap);
      const cx = outerPad + cardW / 2;
      const midY = cy + cardH / 2;

      ctx.save();
      ctx.translate(cx, midY);
      ctx.rotate(tilts[idx % tilts.length]);
      ctx.translate(-cx, -midY);

      ctx.shadowColor = "rgba(0,0,0,0.28)";
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = palette.cardBg;
      ctx.fillRect(outerPad, cy, cardW, cardH);
      ctx.shadowBlur = 0;

      const photoY = cy + innerPad;
      drawStyledCell(
        ctx,
        pair.hostImg,
        outerPad + innerPad,
        photoY,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );
      drawStyledCell(
        ctx,
        pair.guestImg,
        outerPad + innerPad + cellW + cellGap,
        photoY,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );

      if (styling.stickers) {
        drawStickersAroundRow(
          ctx,
          outerPad + innerPad,
          photoY,
          cellW * 2 + cellGap,
          cellH,
          idx,
          palette.accent
        );
      }

      ctx.fillStyle = palette.text;
      ctx.font = "italic 600 28px Georgia, serif";
      ctx.textAlign = "center";
      const label =
        idx === 2 && config.caption.trim()
          ? `${config.caption.trim()} — ${dateStr}`
          : `Moment 0${pair.captureNumber} · ${dateStr}`;
      ctx.fillText(label, canvas.width / 2, cy + cardH - 38);

      ctx.restore();
    });
  } else if (format.id === "film_negative") {
    const sprocketZone = 74;
    const innerLeft = sprocketZone + 20;
    const innerW = canvas.width - innerLeft * 2;
    const colGap = 14;
    const rowGap = 62;
    const topPad = 76;
    const footerH = 92;
    const cellW = (innerW - colGap) / 2;
    const cellH = Math.round(cellW / format.cellAspectRatio);
    canvas.height = topPad + 3 * cellH + 2 * rowGap + footerH;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    ctx.fillStyle = "#0e0e10";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const holeW = 28;
    const holeH = 42;
    ctx.fillStyle = "#f4f4f5";
    for (let y = 32; y < canvas.height - 32; y += 70) {
      drawRoundedRectPath(ctx, 22, y, holeW, holeH, 7);
      ctx.fill();
      drawRoundedRectPath(ctx, canvas.width - 22 - holeW, y, holeW, holeH, 7);
      ctx.fill();
    }

    decoded.forEach((pair, idx) => {
      const y = topPad + idx * (cellH + rowGap);
      drawStyledCell(
        ctx,
        pair.hostImg,
        innerLeft,
        y,
        cellW,
        cellH,
        styling,
        "#f59e0b",
        lcdDate
      );
      drawStyledCell(
        ctx,
        pair.guestImg,
        innerLeft + cellW + colGap,
        y,
        cellW,
        cellH,
        styling,
        "#f59e0b",
        lcdDate
      );
      if (styling.stickers) {
        drawStickersAroundRow(ctx, innerLeft, y, innerW, cellH, idx, "#f59e0b");
      }

      ctx.fillStyle = "#fbbf24";
      ctx.font = "bold 24px monospace";
      ctx.textAlign = "left";
      ctx.fillText(`0${pair.captureNumber}A · DUALBOOTH 400`, innerLeft, y - 16);
      ctx.textAlign = "right";
      ctx.fillText(dateStr, innerLeft + innerW, y - 16);
    });

    ctx.fillStyle = "#e4e4e7";
    ctx.font = "bold 24px monospace";
    ctx.textAlign = "center";
    ctx.fillText(footerLine, canvas.width / 2, canvas.height - 34);
  } else {
    // contact_sheet
    const pad = 64;
    const colGap = 24;
    const rowGap = 52;
    const topPad = 104;
    const footerH = 92;
    const cellW = (canvas.width - pad * 2 - colGap) / 2;
    const cellH = Math.round(cellW / format.cellAspectRatio);
    canvas.height = topPad + 3 * cellH + 2 * rowGap + footerH;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    const bgGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    bgGrad.addColorStop(0, palette.bg);
    bgGrad.addColorStop(1, palette.bgSecondary);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = palette.text;
    ctx.font = "bold 32px monospace";
    ctx.textAlign = "left";
    ctx.fillText("CONTACT SHEET // DUALBOOTH", pad, 62);
    ctx.fillStyle = palette.muted;
    ctx.textAlign = "right";
    ctx.fillText(dateStr, canvas.width - pad, 62);

    decoded.forEach((pair, idx) => {
      const y = topPad + idx * (cellH + rowGap);
      drawStyledCell(
        ctx,
        pair.hostImg,
        pad,
        y,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );
      drawStyledCell(
        ctx,
        pair.guestImg,
        pad + cellW + colGap,
        y,
        cellW,
        cellH,
        styling,
        palette.accent,
        lcdDate
      );
      if (styling.stickers) {
        drawStickersAroundRow(
          ctx,
          pad,
          y,
          cellW * 2 + colGap,
          cellH,
          idx,
          palette.accent
        );
      }

      ctx.fillStyle = palette.muted;
      ctx.font = "bold 22px monospace";
      ctx.textAlign = "left";
      ctx.fillText(`#0${pair.captureNumber}L`, pad, y + cellH + 28);
      ctx.fillText(`#0${pair.captureNumber}R`, pad + cellW + colGap, y + cellH + 28);
    });

    ctx.fillStyle = palette.text;
    ctx.font = "600 24px monospace";
    ctx.textAlign = "center";
    ctx.fillText(footerLine, canvas.width / 2, canvas.height - 36);
  }

  return new Promise<Blob>((resolve, reject) => {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      drawEditionOverlay(
        ctx,
        edition,
        canvas.width,
        canvas.height,
        palette.text,
        palette.muted
      );
      drawTimezoneSeamBadge(ctx, timezoneBadge, canvas.width, canvas.height);
      drawDoodleStrokes(ctx, strokes, canvas.width, canvas.height);
      drawStripStamps(ctx, stamps, canvas.width, canvas.height);
    }
    const quality = exportType === "image/jpeg" ? 0.92 : undefined;
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Canvas export returned empty blob"));
          return;
        }
        resolve(blob);
      },
      exportType,
      quality
    );
  });
}

export async function composeSingleFrame(params: {
  pair: CapturedPair;
  design: DesignConfig;
  backdrop?: StudioBackdropId;
  lensMode?: LensMode;
  exportType?: "image/png" | "image/jpeg";
}): Promise<Blob> {
  const {
    pair,
    design,
    backdrop = "none",
    lensMode = "standard",
    exportType = "image/png",
  } = params;
  const { config, styling } = resolveDesignTokens(design);
  const palette = getPaperPalette(config.website_theme);

  const rawHost = await blobToImageBitmap(pair.hostBlob);
  const rawGuest = await blobToImageBitmap(pair.guestBlob);
  const hostImg = applyLensToSource(
    backdrop !== "none"
      ? (await compositeWithBackdrop(rawHost, backdrop)) ?? rawHost
      : rawHost,
    lensMode
  );
  const guestImg = applyLensToSource(
    backdrop !== "none"
      ? (await compositeWithBackdrop(rawGuest, backdrop)) ?? rawGuest
      : rawGuest,
    lensMode
  );

  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pad = 32;
  const gap = 14;
  const cellW = (canvas.width - pad * 2 - gap) / 2;
  const cellH = Math.round(cellW / (4 / 3));
  const topY = Math.round((canvas.height - cellH - 56) / 2);

  const now = new Date();
  const lcdDate = `'${String(now.getFullYear()).slice(-2)} ${String(
    now.getMonth() + 1
  ).padStart(2, "0")} ${String(now.getDate()).padStart(2, "0")}`;

  drawStyledCell(ctx, hostImg, pad, topY, cellW, cellH, styling, palette.accent, lcdDate);
  drawStyledCell(
    ctx,
    guestImg,
    pad + cellW + gap,
    topY,
    cellW,
    cellH,
    styling,
    palette.accent,
    lcdDate
  );

  ctx.fillStyle = palette.muted;
  ctx.font = "bold 20px monospace";
  ctx.textAlign = "center";
  ctx.fillText(
    `DUALBOOTH · SHOT 0${pair.captureNumber} / 03`,
    canvas.width / 2,
    canvas.height - 24
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Canvas export returned empty blob"));
        else resolve(blob);
      },
      exportType,
      exportType === "image/jpeg" ? 0.92 : undefined
    );
  });
}

export async function composeStoryCard(params: {
  pairs: CapturedPair[];
  design: DesignConfig;
  edition?: BoothEditionId;
  backdrop?: StudioBackdropId;
  lensMode?: LensMode;
  strokes?: DoodleStroke[];
  stamps?: StripStamp[];
  timezoneBadge?: string | null;
  tag?: string | null;
}): Promise<Blob> {
  const {
    pairs,
    design,
    edition = "standard",
    backdrop = "none",
    lensMode = "standard",
    strokes = [],
    stamps = [],
    timezoneBadge = null,
    tag,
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
  const stripImg = await blobToImageBitmap(stripBlob);

  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Warm Darkroom story backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bgGrad.addColorStop(0, "#1c1a18");
  bgGrad.addColorStop(0.5, "#161513");
  bgGrad.addColorStop(1, "#12110f");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Fit composed strip centered on 9:16 story canvas
  const maxW = 760;
  const maxH = 1440;
  const scale = Math.min(maxW / stripImg.width, maxH / stripImg.height);
  const drawW = Math.round(stripImg.width * scale);
  const drawH = Math.round(stripImg.height * scale);
  const dx = Math.round((canvas.width - drawW) / 2);
  const dy = Math.round((canvas.height - drawH) / 2) - 40;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 20;
  ctx.drawImage(stripImg, dx, dy, drawW, drawH);
  ctx.restore();

  ctx.fillStyle = "#efe9de";
  ctx.font = "500 32px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(tag ? `DualBooth · ${tag}` : "DualBooth", canvas.width / 2, canvas.height - 120);

  ctx.fillStyle = "#8a847a";
  ctx.font = "24px monospace";
  ctx.fillText("Two cameras · One photostrip", canvas.width / 2, canvas.height - 76);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("Story card export returned empty blob"));
      else resolve(blob);
    }, "image/png");
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
