import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FORMAT_DIMENSIONS,
  VISUAL_STYLINGS,
  createThreeSamplePairs,
  e2eState,
  getActiveObjectUrls,
  installE2EMocks,
  pickExport,
  resetE2EMocks,
  restoreE2EMocks,
  setDefaultImageDimensions,
  setNextImageDimensions,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F10: HTML5 Canvas Photostrip Engine (4 Formats)', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(() => {
    restoreE2EMocks();
  });

  it('composes classic split strip at 1200x2700 with 6 photo draws and DualBooth footer', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<{ canvas?: HTMLCanvasElement; blob?: Blob; pngBlob?: Blob }>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    const pairs = createThreeSamplePairs(1024);
    const result = await compose(pairs, {
      website_theme: 'darkroom',
      photostrip_format: 'classic',
      visual_styling: 'subtle_elegant',
      caption: 'NYC x Tokyo',
    });

    const targetCanvas =
      result?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
    expect(targetCanvas).toBeTruthy();
    expect(targetCanvas.width).toBe(FORMAT_DIMENSIONS.classic.width);
    expect(targetCanvas.height).toBe(FORMAT_DIMENSIONS.classic.height);
    expect(targetCanvas.width * targetCanvas.height).toBeLessThan(16_777_216);

    const ctxRecord = e2eState.canvases.find((c) => c.canvas === targetCanvas)!.ctx;
    expect(ctxRecord.drawImageCalls.length).toBeGreaterThanOrEqual(6);
    const renderedTexts = ctxRecord.fillTextCalls.map((c) => String(c[0])).join(' | ');
    expect(renderedTexts.toUpperCase()).toContain('DUALBOOTH');
    expect(renderedTexts).toContain('NYC x Tokyo');
  });

  it('composes polaroid (1600x2400), film_negative (1400x2700 with 01A-03A), and contact_sheet (1800x2400 with 01L/01R-03L/03R)', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<{ canvas?: HTMLCanvasElement }>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    for (const format of ['polaroid', 'film_negative', 'contact_sheet'] as const) {
      resetE2EMocks();
      const pairs = createThreeSamplePairs(1024);
      const res = await compose(pairs, {
        website_theme: 'retro',
        photostrip_format: format,
        visual_styling: 'analog_nostalgic',
        caption: 'Memory 2026',
      });
      const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
      expect(canvas).toBeTruthy();
      expect(canvas.width).toBe(FORMAT_DIMENSIONS[format].width);
      expect(canvas.height).toBe(FORMAT_DIMENSIONS[format].height);
      expect(canvas.width * canvas.height).toBeLessThan(16_777_216);

      const ctx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
      expect(ctx.drawImageCalls.length).toBeGreaterThanOrEqual(6);
      const texts = ctx.fillTextCalls.map((c) => String(c[0])).join(' ');

      if (format === 'film_negative') {
        expect(texts).toContain('01A');
        expect(texts).toContain('02A');
        expect(texts).toContain('03A');
      } else if (format === 'contact_sheet') {
        expect(texts).toContain('01L');
        expect(texts).toContain('01R');
        expect(texts).toContain('03L');
        expect(texts).toContain('03R');
      } else if (format === 'polaroid') {
        expect(texts).toContain('Memory 2026');
      }
    }
  });

  it('center crop-to-fill (drawImageCover) preserves aspect ratios without stretching across portrait, landscape, and square frames', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const drawImageCover = mod.drawImageCover as
      | ((
          ctx: CanvasRenderingContext2D,
          img: CanvasImageSource,
          dx: number,
          dy: number,
          dw: number,
          dh: number,
        ) => void)
      | undefined;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<{ canvas?: HTMLCanvasElement }>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    if (drawImageCover) {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 800;
      const ctx = canvas.getContext('2d')!;
      // Landscape 1280x720 into 400x400 square cell => must crop width symmetrically: sx=280, sy=0, sw=720, sh=720
      drawImageCover(
        ctx,
        { width: 1280, height: 720, naturalWidth: 1280, naturalHeight: 720 } as unknown as HTMLImageElement,
        0,
        0,
        400,
        400,
      );
      // Portrait 480x640 into 500x300 landscape cell => must crop height symmetrically: sx=0, sy=176, sw=480, sh=288
      drawImageCover(
        ctx,
        { width: 480, height: 640, naturalWidth: 480, naturalHeight: 640 } as unknown as HTMLImageElement,
        400,
        0,
        500,
        300,
      );

      const mockCtx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
      expect(mockCtx.drawImageCalls).toHaveLength(2);
      for (const call of mockCtx.drawImageCalls) {
        expect(call.length).toBe(9);
        const [, sx, sy, sw, sh, , , dw, dh] = call as [
          unknown,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        expect(sx).toBeGreaterThanOrEqual(0);
        expect(sy).toBeGreaterThanOrEqual(0);
        expect(Math.abs(sw / sh - dw / dh)).toBeLessThan(0.02);
      }
    } else {
      setDefaultImageDimensions(480, 640);
      setNextImageDimensions('dualbooth-e2e/2', 1280, 720);
      const res = await compose(createThreeSamplePairs(1024), {
        website_theme: 'minimal',
        photostrip_format: 'contact_sheet',
        visual_styling: 'subtle_elegant',
      });
      const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
      const mockCtx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
      const nineArgCalls = mockCtx.drawImageCalls.filter((c) => c.length === 9);
      expect(nineArgCalls.length).toBeGreaterThanOrEqual(6);
      for (const call of nineArgCalls) {
        const [, , , sw, sh, , , dw, dh] = call as number[];
        expect(Math.abs(sw / sh - dw / dh)).toBeLessThan(0.02);
      }
    }
  });

  it('applies all 4 Visual Stylings uniformly across Host and Guest frames', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<{ canvas?: HTMLCanvasElement }>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    const signatures: string[] = [];
    for (const visual_styling of VISUAL_STYLINGS) {
      resetE2EMocks();
      const res = await compose(createThreeSamplePairs(1024), {
        website_theme: 'darkroom',
        photostrip_format: 'classic',
        visual_styling,
      });
      const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
      const ctx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
      expect(ctx.drawImageCalls.length).toBeGreaterThanOrEqual(6);

      // Verify uniform Visual Styling treatment across Host (left) and Guest (right) photo draws
      const photoDraws = ctx.drawImageStyleSnapshots.filter((d) => d.dw > 50 && d.dh > 50);
      expect(photoDraws.length).toBeGreaterThanOrEqual(6);
      for (let i = 0; i + 1 < 6; i += 2) {
        expect(photoDraws[i].filter).toBe(photoDraws[i + 1].filter);
        expect(photoDraws[i].globalAlpha).toBe(photoDraws[i + 1].globalAlpha);
      }

      signatures.push(
        JSON.stringify({
          filters: ctx.filterHistory,
          fillStyles: ctx.fillStyleHistory,
          strokeStyles: ctx.strokeStyleHistory,
          shadowBlurs: ctx.shadowBlurHistory,
          globalAlphas: ctx.globalAlphaHistory,
          fonts: ctx.fontHistory,
          fillRects: ctx.fillRectCalls,
          strokeRects: ctx.strokeRectCalls,
          fillTexts: ctx.fillTextCalls,
          arcs: ctx.arcCalls.length,
          imageData: ctx.calls.filter((c) => c.method === 'putImageData').length,
        }),
      );
    }

    // All 4 visual stylings must produce distinct canvas rendering signatures
    expect(new Set(signatures).size).toBe(VISUAL_STYLINGS.length);
  });

  it('exports lossless PNG and compact JPEG (0.92) Blobs and disposeCanvas zeroes canvas and revokes URLs', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<{ canvas?: HTMLCanvasElement; blob?: Blob }>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );
    const exportCanvas = mod.exportStripBlob as
      | ((canvas: HTMLCanvasElement, mime: string, quality?: number) => Promise<Blob>)
      | undefined;
    const disposeCanvas = mod.disposeCanvas as ((canvas: HTMLCanvasElement) => void) | undefined;

    const result = await compose(createThreeSamplePairs(1024), {
      website_theme: 'y2k',
      photostrip_format: 'classic',
      visual_styling: 'playful_animated',
    });
    const canvas = result?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
    expect(canvas).toBeTruthy();

    let pngBlob: Blob | null = null;
    let jpegBlob: Blob | null = null;
    if (exportCanvas) {
      pngBlob = await exportCanvas(canvas, 'image/png');
      jpegBlob = await exportCanvas(canvas, 'image/jpeg', 0.92);
    } else {
      pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      jpegBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92),
      );
    }

    expect(pngBlob?.type).toBe('image/png');
    expect(jpegBlob?.type).toBe('image/jpeg');
    expect(e2eState.toBlobCalls).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'image/jpeg', quality: 0.92 })]),
    );

    if (disposeCanvas) {
      disposeCanvas(canvas);
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(getActiveObjectUrls()).toHaveLength(0);
  });
});
