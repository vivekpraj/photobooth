import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { computeCenterCropRect, type CapturedPair } from "./imageComposer";
import { resolveDesignTokens, type DesignConfig } from "./designConfig";

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to decode GIF frame"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function composeAnimatedStripGif(params: {
  pairs: CapturedPair[];
  hostBursts?: Map<number, Blob[]>;
  guestBursts?: Map<number, Blob[]>;
  design: DesignConfig;
}): Promise<Blob> {
  const { pairs, hostBursts, guestBursts, design } = params;
  if (pairs.length !== 3) {
    throw new Error("Exactly 3 captured pairs are required for Animated GIF");
  }

  const ordered = [...pairs].sort((a, b) => a.captureNumber - b.captureNumber);
  const { config, styling } = resolveDesignTokens(design);

  const width = 480;
  const pad = 24;
  const colGap = 8;
  const rowGap = 14;
  const footerH = 64;
  const cellW = (width - pad * 2 - colGap) / 2;
  const cellH = Math.round(cellW / (4 / 3));
  const height = pad + 3 * cellH + 2 * rowGap + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const decodedRows = await Promise.all(
    ordered.map(async (pair) => {
      const hostFinal = await blobToImage(pair.hostBlob);
      const guestFinal = await blobToImage(pair.guestBlob);
      const hBursts = await Promise.all(
        (hostBursts?.get(pair.captureNumber) ?? []).map(blobToImage)
      );
      const gBursts = await Promise.all(
        (guestBursts?.get(pair.captureNumber) ?? []).map(blobToImage)
      );
      return {
        hostFrames: [...hBursts, hostFinal],
        guestFrames:
          pair.hostBlob === pair.guestBlob
            ? [...hBursts, hostFinal]
            : [...gBursts, guestFinal],
      };
    })
  );

  // Build 4 animation frames (boomerang: 0 -> 1 -> 2 -> 1)
  const frameIndices = [0, 1, 2, 1];
  const gif = GIFEncoder();

  const bgColor =
    config.website_theme === "retro"
      ? "#f2e4c7"
      : config.website_theme === "y2k"
        ? "#fce7f3"
        : config.website_theme === "minimal"
          ? "#ffffff"
          : "#0e0c18";
  const textColor =
    config.website_theme === "retro"
      ? "#2e1d0f"
      : config.website_theme === "y2k"
        ? "#1e1b4b"
        : config.website_theme === "minimal"
          ? "#171717"
          : "#f4f2ff";

  for (let f = 0; f < frameIndices.length; f++) {
    const burstIdx = frameIndices[f];
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    decodedRows.forEach((row, rIdx) => {
      const y = pad + rIdx * (cellH + rowGap);
      const hostImg =
        row.hostFrames[Math.min(burstIdx, row.hostFrames.length - 1)];
      const guestImg =
        row.guestFrames[Math.min(burstIdx, row.guestFrames.length - 1)];

      const drawHalf = (img: HTMLImageElement, dx: number) => {
        const crop = computeCenterCropRect(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          cellW,
          cellH
        );
        ctx.save();
        ctx.filter = styling.canvasFilter;
        ctx.drawImage(
          img,
          crop.sx,
          crop.sy,
          crop.sWidth,
          crop.sHeight,
          dx,
          y,
          cellW,
          cellH
        );
        ctx.restore();
      };

      drawHalf(hostImg, pad);
      drawHalf(guestImg, pad + cellW + colGap);
    });

    ctx.fillStyle = textColor;
    ctx.font = "bold 20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("DUALBOOTH · LIVE", width / 2, height - 24);

    const imageData = ctx.getImageData(0, 0, width, height);
    const palette = quantize(imageData.data, 128);
    const index = applyPalette(imageData.data, palette);
    gif.writeFrame(index, width, height, {
      palette,
      delay: f === 2 ? 450 : 220,
    });
  }

  gif.finish();
  return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
}
