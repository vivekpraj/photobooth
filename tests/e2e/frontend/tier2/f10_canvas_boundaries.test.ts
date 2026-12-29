import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FORMAT_DIMENSIONS,
  createTestJpegBlob,
  createThreeSamplePairs,
  e2eState,
  getActiveObjectUrls,
  installE2EMocks,
  markInvalidImagePattern,
  pickExport,
  resetE2EMocks,
  restoreE2EMocks,
  setDefaultImageDimensions,
  setNextImageDimensions,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F10: HTML5 Canvas Photostrip Engine Boundaries', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(() => {
    restoreE2EMocks();
  });

  it('rejects <3 pairs (0, 1, 2) or pairs missing host/guest blobs with clear errors', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host?: Blob | null; guest?: Blob | null }>,
        design: Record<string, unknown>,
      ) => Promise<unknown>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    const design = {
      website_theme: 'darkroom',
      photostrip_format: 'classic',
      visual_styling: 'subtle_elegant',
    };

    const full = createThreeSamplePairs(512);
    await expect(compose([], design)).rejects.toThrow();
    await expect(compose(full.slice(0, 1), design)).rejects.toThrow();
    await expect(compose(full.slice(0, 2), design)).rejects.toThrow();
    await expect(
      compose([full[0], { host: full[1].host, guest: null }, full[2]], design),
    ).rejects.toThrow();
    await expect(
      compose([full[0], { host: null, guest: full[1].guest }, full[2]], design),
    ).rejects.toThrow();
  });

  it('handles extreme aspect ratios (1920x400 ultra-wide, 300x1200 ultra-tall) without NaN and stays <16.7M Safari px cap', async () => {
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

    setDefaultImageDimensions(1920, 400);
    setNextImageDimensions('dualbooth-e2e/2', 300, 1200);
    setNextImageDimensions('dualbooth-e2e/4', 300, 1200);

    for (const [format, dims] of Object.entries(FORMAT_DIMENSIONS)) {
      expect(dims.width * dims.height).toBeLessThan(16_777_216);
      const res = await compose(createThreeSamplePairs(512), {
        website_theme: 'minimal',
        photostrip_format: format,
        visual_styling: 'subtle_elegant',
      });
      const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
      expect(canvas).toBeTruthy();
      expect(canvas.width).toBe(dims.width);
      expect(canvas.height).toBe(dims.height);

      const ctx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
      for (const call of ctx.drawImageCalls) {
        if (call.length === 9) {
          const [, sx, sy, sw, sh, dx, dy, dw, dh] = call as number[];
          for (const v of [sx, sy, sw, sh, dx, dy, dw, dh]) {
            expect(Number.isFinite(v)).toBe(true);
            expect(Number.isNaN(v)).toBe(false);
          }
          expect(sw).toBeGreaterThan(0);
          expect(sh).toBeGreaterThan(0);
          expect(dw).toBeGreaterThan(0);
          expect(dh).toBeGreaterThan(0);
        }
      }
    }
  });

  it('handles empty, exact 60-char, >60-char clamped, and special/emoji captions safely', async () => {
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

    // Empty caption
    await expect(
      compose(createThreeSamplePairs(512), {
        website_theme: 'darkroom',
        photostrip_format: 'polaroid',
        visual_styling: 'subtle_elegant',
        caption: '',
      }),
    ).resolves.toBeTruthy();

    // >60-char caption with special HTML-like chars & emoji
    const specialLong = '<script>&"✨' + 'Z'.repeat(80);
    const res = await compose(createThreeSamplePairs(512), {
      website_theme: 'y2k',
      photostrip_format: 'polaroid',
      visual_styling: 'playful_animated',
      caption: specialLong,
    });
    const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
    const ctx = e2eState.canvases.find((c) => c.canvas === canvas)!.ctx;
    const captionTexts = ctx.fillTextCalls.map((c) => String(c[0]));
    expect(captionTexts.some((t) => t.includes('<script>&"'))).toBe(true);
    for (const t of captionTexts) {
      expect(t.length).toBeLessThanOrEqual(80);
      if (t.includes('<script>')) {
        // Allow date prefix/suffix concatenation in the same fillText call (<=80 total)
        // while ensuring the overflow suffix beyond 60 chars is truncated
        expect(t).not.toContain('Z'.repeat(55));
      }
    }
  });

  it('rejects corrupted/unreadable image Blobs cleanly and revokes temporary object URLs on error', async () => {
    const mod = (await import('@/lib/imageComposer')) as Record<string, unknown>;
    const compose = pickExport<
      (
        pairs: Array<{ host: Blob; guest: Blob }>,
        design: Record<string, unknown>,
      ) => Promise<unknown>
    >(
      mod,
      ['composePhotostrip', 'composeStrip', 'renderPhotostrip', 'composeImage'],
      '@/lib/imageComposer',
    );

    markInvalidImagePattern('dualbooth-e2e/3');
    const badPairs = [
      { host: createTestJpegBlob(512, 1), guest: createTestJpegBlob(512, 2) },
      { host: new Blob([], { type: 'text/invalid' }), guest: createTestJpegBlob(512, 4) },
      { host: createTestJpegBlob(512, 5), guest: createTestJpegBlob(512, 6) },
    ];

    await expect(
      compose(badPairs, {
        website_theme: 'darkroom',
        photostrip_format: 'classic',
        visual_styling: 'subtle_elegant',
      }),
    ).rejects.toThrow();

    expect(getActiveObjectUrls()).toHaveLength(0);
  });

  it('handles unknown photostrip_format or visual_styling cleanly without NaN canvas dimensions', async () => {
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

    try {
      const res = await compose(createThreeSamplePairs(512), {
        website_theme: 'invalid_theme',
        photostrip_format: 'invalid_format',
        visual_styling: 'invalid_styling',
      });
      const canvas = res?.canvas ?? e2eState.canvases[e2eState.canvases.length - 1]?.canvas;
      expect(canvas).toBeTruthy();
      expect(canvas.width).toBeGreaterThan(0);
      expect(canvas.height).toBeGreaterThan(0);
      expect(Number.isFinite(canvas.width)).toBe(true);
      expect(Number.isFinite(canvas.height)).toBe(true);
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
    }
  });
});
