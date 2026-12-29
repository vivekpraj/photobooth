import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MockMediaStream,
  cleanupRenderedRoots,
  clickElement,
  createTestJpegBlob,
  e2eState,
  findButtonByText,
  flushAsync,
  getActiveObjectUrls,
  installE2EMocks,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F9: Synced 3-Shot Capture, Abort & Retake Cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    vi.useRealTimers();
    restoreE2EMocks();
  });

  it('CaptureButton is enabled when ready and invokes capture trigger on click', async () => {
    const mod = (await import('@/components/CaptureButton')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      CaptureButton?: React.ComponentType<Record<string, unknown>>;
    };
    const CaptureButton = mod.CaptureButton ?? mod.default!;
    let clicked = 0;

    const { container } = await renderReact(
      React.createElement(CaptureButton, {
        disabled: false,
        isDisabled: false,
        isCapturing: false,
        captureCount: 0,
        onCapture: () => {
          clicked += 1;
        },
        onClick: () => {
          clicked += 1;
        },
      }),
    );
    await flushAsync();

    const btn = container.querySelector('button') ?? findButtonByText(container, /capture|snap|shoot/i);
    expect(btn).not.toBeNull();
    expect(btn!.disabled).toBe(false);

    await clickElement(btn!);
    expect(clicked).toBeGreaterThanOrEqual(1);
  });

  it('Countdown renders 3-2-1 digits and shot progress labels 01 / 03 through 03 / 03', async () => {
    const mod = (await import('@/components/Countdown')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      Countdown?: React.ComponentType<Record<string, unknown>>;
    };
    const Countdown = mod.Countdown ?? mod.default!;

    for (const [shot, digit] of [
      [1, 3],
      [2, 2],
      [3, 1],
    ] as const) {
      const view = await renderReact(
        React.createElement(Countdown, {
          seconds: digit,
          count: digit,
          remaining: digit,
          secondsLeft: digit,
          captureNumber: shot,
          shotNumber: shot,
          totalShots: 3,
          isActive: true,
          visible: true,
          active: true,
        }),
      );
      await flushAsync();

      const text = view.container.textContent ?? '';
      expect(text).toContain(String(digit));
      expect(text).toMatch(new RegExp(`0?${shot}\\s*/\\s*0?3`));
      await view.unmount();
    }
  });

  it('useCapture schedules countdown using serverOffsetMs and captures horizontally mirrored JPEG at quality 0.9', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };

    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    const sentFrames: Array<{ captureNumber: number; blob: Blob }> = [];
    const sentWsEvents: Array<Record<string, unknown>> = [];
    let hookApi: Record<string, unknown> | null = null;

    function CaptureHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 1000,
        sendFrame: async (captureNumber: number, blob: Blob) => {
          sentFrames.push({ captureNumber, blob });
        },
        sendMessage: (msg: Record<string, unknown>) => sentWsEvents.push(msg),
        sendSignal: (msg: Record<string, unknown>) => sentWsEvents.push(msg),
      });
      return React.createElement('div', null, 'capture-harness');
    }

    await renderReact(React.createElement(CaptureHarness));
    await flushAsync();

    const localNow = Date.now();
    // Server clock is +1000ms ahead of local clock, and capture_at is 3000ms from now in server time
    const captureAtServer = localNow + 1000 + 3000;
    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as
      | ((ev: { capture_number: number; capture_at: number }) => void)
      | undefined;
    expect(scheduleFn, 'useCapture must expose capture_scheduled handler').toBeTruthy();

    await act(async () => {
      scheduleFn!({ capture_number: 1, capture_at: captureAtServer });
    });

    // At 2000ms local elapsed, capture must NOT have fired yet (offset-adjusted target is 3000ms)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(e2eState.toBlobCalls.length).toBe(0);

    // Advance past 3000ms local elapsed
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    await flushAsync();

    expect(e2eState.toBlobCalls.length).toBeGreaterThanOrEqual(1);
    const jpegCall = e2eState.toBlobCalls[e2eState.toBlobCalls.length - 1];
    expect(jpegCall.type).toBe('image/jpeg');
    expect(jpegCall.quality).toBeCloseTo(0.9, 2);

    const captureCtx = e2eState.canvases.find((c) => c.ctx.drawImageCalls.length > 0)?.ctx;
    expect(captureCtx).toBeTruthy();
    expect(captureCtx!.translateCalls.length).toBeGreaterThanOrEqual(1);
    expect(captureCtx!.scaleCalls).toEqual(expect.arrayContaining([[-1, 1]]));
    expect(sentFrames.length).toBe(1);
    expect(sentFrames[0].captureNumber).toBe(1);
  });

  it('completes all 3 paired captures and stores 3 { host, guest } frame pairs', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };

    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    const wsEvents: Array<Record<string, unknown>> = [];
    let hookApi: Record<string, unknown> | null = null;

    function ThreeShotHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {},
        sendMessage: (m: Record<string, unknown>) => wsEvents.push(m),
        sendSignal: (m: Record<string, unknown>) => wsEvents.push(m),
      });
      return React.createElement('div', null, 'three-shot');
    }

    await renderReact(React.createElement(ThreeShotHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;
    const receivePeerFn = (hookApi!.handleRemoteFrame ??
      hookApi!.onRemoteFrame ??
      hookApi!.receivePeerFrame) as (captureNumber: number, blob: Blob) => void;
    expect(receivePeerFn, 'useCapture must accept incoming peer frames').toBeTruthy();

    for (const shot of [1, 2, 3]) {
      await act(async () => {
        scheduleFn({ capture_number: shot, capture_at: Date.now() + 100 });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      await act(async () => {
        receivePeerFn(shot, createTestJpegBlob(1024, shot));
      });
      await flushAsync();
    }

    const pairs = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
    expect(Array.isArray(pairs)).toBe(true);
    expect(pairs).toHaveLength(3);
    expect(
      wsEvents.some((e) => e.type === 'capture_complete'),
      'Expected capture_complete WS messages',
    ).toBe(true);
  });

  it('retake clears all 3 pairs, revokes object URLs, and zeroes offscreen capture canvases', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };

    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    const wsEvents: Array<Record<string, unknown>> = [];
    let hookApi: Record<string, unknown> | null = null;

    function RetakeHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {},
        sendMessage: (m: Record<string, unknown>) => wsEvents.push(m),
        sendSignal: (m: Record<string, unknown>) => wsEvents.push(m),
      });
      return React.createElement('div', null, 'retake');
    }

    await renderReact(React.createElement(RetakeHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;
    const receivePeerFn = (hookApi!.handleRemoteFrame ??
      hookApi!.onRemoteFrame ??
      hookApi!.receivePeerFrame) as (captureNumber: number, blob: Blob) => void;

    for (const shot of [1, 2, 3]) {
      await act(async () => {
        scheduleFn({ capture_number: shot, capture_at: Date.now() + 50 });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
      await act(async () => {
        receivePeerFn(shot, createTestJpegBlob(1024, shot));
      });
      await flushAsync();
    }

    const retakeFn = (hookApi!.retake ?? hookApi!.resetCaptures ?? hookApi!.requestRetake) as
      | (() => void)
      | undefined;
    expect(retakeFn, 'useCapture must expose retake/resetCaptures').toBeTruthy();

    await act(async () => {
      retakeFn!();
    });
    await flushAsync();

    const pairsAfter = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
    expect(pairsAfter).toHaveLength(0);
    expect(getActiveObjectUrls()).toHaveLength(0);
    expect(e2eState.canvases.length).toBeGreaterThanOrEqual(1);
    for (const entry of e2eState.canvases) {
      expect(entry.canvas.width).toBe(0);
      expect(entry.canvas.height).toBe(0);
    }
  });
});
