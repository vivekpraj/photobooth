export type StudioBackdropId =
  | "none"
  | "velvet_curtain"
  | "photoism_grey"
  | "sunset_hour"
  | "seoul_pink";

export interface StudioBackdropMeta {
  id: StudioBackdropId;
  label: string;
  swatch: string;
  tintCss: string;
}

export const STUDIO_BACKDROPS: StudioBackdropMeta[] = [
  { id: "none", label: "Original Room", swatch: "#27272a", tintCss: "none" },
  {
    id: "photoism_grey",
    label: "Photoism Grey",
    swatch: "#a1a1aa",
    tintCss: "brightness(1.06) contrast(1.08) saturate(0.95)",
  },
  {
    id: "velvet_curtain",
    label: "Velvet Stage",
    swatch: "#7f1d1d",
    tintCss: "brightness(1.05) contrast(1.06) saturate(1.08)",
  },
  {
    id: "seoul_pink",
    label: "Seoul Pastel",
    swatch: "#f9a8d4",
    tintCss: "brightness(1.1) contrast(1.02) saturate(1.06)",
  },
  {
    id: "sunset_hour",
    label: "Golden Hour",
    swatch: "#fb923c",
    tintCss: "brightness(1.08) sepia(0.14) saturate(1.15)",
  },
];

export function drawStudioBackdrop(
  ctx: CanvasRenderingContext2D,
  backdropId: StudioBackdropId,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  if (backdropId === "photoism_grey") {
    // Seamless studio cyclorama grey with overhead softbox falloff
    const grad = ctx.createRadialGradient(
      dx + dw * 0.5,
      dy + dh * 0.28,
      dw * 0.08,
      dx + dw * 0.5,
      dy + dh * 0.55,
      dw * 0.9
    );
    grad.addColorStop(0, "#f4f4f5");
    grad.addColorStop(0.5, "#b4b4bc");
    grad.addColorStop(1, "#52525b");
    ctx.fillStyle = grad;
    ctx.fillRect(dx, dy, dw, dh);
    return;
  }

  if (backdropId === "velvet_curtain") {
    const base = ctx.createRadialGradient(
      dx + dw * 0.5,
      dy + dh * 0.3,
      dw * 0.05,
      dx + dw * 0.5,
      dy + dh * 0.6,
      dw * 0.85
    );
    base.addColorStop(0, "#991b1b");
    base.addColorStop(0.6, "#5c0b0b");
    base.addColorStop(1, "#230404");
    ctx.fillStyle = base;
    ctx.fillRect(dx, dy, dw, dh);

    // Soft blurred vertical curtain folds
    ctx.save();
    ctx.filter = "blur(6px)";
    const foldW = dw / 7;
    for (let i = 0; i < 7; i++) {
      const fx = dx + i * foldW;
      const fold = ctx.createLinearGradient(fx, dy, fx + foldW, dy);
      fold.addColorStop(0, "rgba(0,0,0,0.38)");
      fold.addColorStop(0.5, "rgba(255,160,160,0.12)");
      fold.addColorStop(1, "rgba(0,0,0,0.4)");
      ctx.fillStyle = fold;
      ctx.fillRect(fx, dy, foldW, dh);
    }
    ctx.restore();
    return;
  }

  if (backdropId === "seoul_pink") {
    const pink = ctx.createRadialGradient(
      dx + dw * 0.5,
      dy + dh * 0.35,
      dw * 0.08,
      dx + dw * 0.5,
      dy + dh * 0.55,
      dw * 0.85
    );
    pink.addColorStop(0, "#fff1f2");
    pink.addColorStop(0.45, "#fbcfe8");
    pink.addColorStop(1, "#db2777");
    ctx.fillStyle = pink;
    ctx.fillRect(dx, dy, dw, dh);
    return;
  }

  // sunset_hour
  const sun = ctx.createLinearGradient(dx, dy, dx + dw * 0.4, dy + dh);
  sun.addColorStop(0, "#fed7aa");
  sun.addColorStop(0.4, "#fb923c");
  sun.addColorStop(0.75, "#db2777");
  sun.addColorStop(1, "#312e81");
  ctx.fillStyle = sun;
  ctx.fillRect(dx, dy, dw, dh);

  // Soft bokeh orbs
  ctx.save();
  ctx.filter = "blur(14px)";
  ctx.fillStyle = "rgba(255, 247, 214, 0.32)";
  ctx.beginPath();
  ctx.arc(dx + dw * 0.2, dy + dh * 0.25, dw * 0.16, 0, Math.PI * 2);
  ctx.arc(dx + dw * 0.82, dy + dh * 0.42, dw * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let segmenterPromise: Promise<any | null> | null = null;

async function getSegmenter() {
  if (typeof window === "undefined") return null;
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      try {
        const vision = await import("@mediapipe/tasks-vision");
        const wasmRoot =
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
        const fileset = await vision.FilesetResolver.forVisionTasks(wasmRoot);
        const segmenter = await vision.ImageSegmenter.createFromOptions(
          fileset,
          {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
              delegate: "GPU",
            },
            runningMode: "IMAGE",
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          }
        );
        return segmenter;
      } catch {
        return null;
      }
    })();
  }
  return segmenterPromise;
}

export async function compositeWithBackdrop(
  img: HTMLImageElement,
  backdropId: StudioBackdropId
): Promise<HTMLCanvasElement | null> {
  if (backdropId === "none") return null;
  const segmenter = await getSegmenter();
  if (!segmenter) return null;

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w === 0 || h === 0) return null;

  try {
    const result = segmenter.segment(img);
    const masks = result?.confidenceMasks;
    if (!masks || masks.length === 0) return null;

    const maskData: Float32Array = masks[0].getAsFloat32Array();

    // Build feathered alpha mask canvas
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = w;
    maskCanvas.height = h;
    const maskCtx = maskCanvas.getContext("2d");
    if (!maskCtx) return null;

    const maskImg = maskCtx.createImageData(w, h);
    let fgLumaSum = 0;
    let fgCount = 0;

    // Sample foreground luminance while writing soft confidence alpha
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    const sampleCtx = sampleCanvas.getContext("2d");
    if (!sampleCtx) return null;
    sampleCtx.drawImage(img, 0, 0, w, h);
    const srcPixels = sampleCtx.getImageData(0, 0, w, h).data;

    for (let i = 0; i < maskData.length; i++) {
      const conf = maskData[i];
      const alpha =
        conf <= 0.32
          ? 0
          : conf >= 0.78
            ? 255
            : Math.round(((conf - 0.32) / 0.46) * 255);
      maskImg.data[i * 4] = 255;
      maskImg.data[i * 4 + 1] = 255;
      maskImg.data[i * 4 + 2] = 255;
      maskImg.data[i * 4 + 3] = alpha;

      if (conf > 0.65 && i % 8 === 0) {
        const p = i * 4;
        fgLumaSum +=
          0.299 * srcPixels[p] + 0.587 * srcPixels[p + 1] + 0.114 * srcPixels[p + 2];
        fgCount++;
      }
    }
    maskCtx.putImageData(maskImg, 0, 0);

    // Bojeong luminance auto-lift for dim bedrooms
    const avgLuma = fgCount > 0 ? fgLumaSum / fgCount : 120;
    const autoLift = avgLuma < 95 ? 1.18 : avgLuma < 120 ? 1.08 : 1.0;

    // Cut foreground with feathered blur mask
    const fgCanvas = document.createElement("canvas");
    fgCanvas.width = w;
    fgCanvas.height = h;
    const fgCtx = fgCanvas.getContext("2d");
    if (!fgCtx) return null;

    const meta =
      STUDIO_BACKDROPS.find((b) => b.id === backdropId) ?? STUDIO_BACKDROPS[0];
    fgCtx.filter = `${meta.tintCss} brightness(${autoLift})`;
    fgCtx.drawImage(img, 0, 0, w, h);
    fgCtx.filter = "blur(2.5px)";
    fgCtx.globalCompositeOperation = "destination-in";
    fgCtx.drawImage(maskCanvas, 0, 0, w, h);
    fgCtx.globalCompositeOperation = "source-over";
    fgCtx.filter = "none";

    // Composite foreground onto studio backdrop
    const outCanvas = document.createElement("canvas");
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) return null;

    drawStudioBackdrop(outCtx, backdropId, 0, 0, w, h);
    outCtx.drawImage(fgCanvas, 0, 0);

    masks[0].close?.();
    return outCanvas;
  } catch {
    return null;
  }
}
