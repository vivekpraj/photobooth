import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MockMediaStream,
  cleanupRenderedRoots,
  clickElement,
  createTestJpegBlob,
  e2eState,
  flushAsync,
  getActiveObjectUrls,
  installE2EMocks,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F9: Synced 3-Shot Capture, Abort & Cleanup Boundaries', () => {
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

  it('CaptureButton is disabled while capturing or disconnected and ignores rapid double-clicks', async () => {
    const mod = (await import('@/components/CaptureButton')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      CaptureButton?: React.ComponentType<Record<string, unknown>>;
    };
    const CaptureButton = mod.CaptureButton ?? mod.default!;
    let triggers = 0;

    const disabledView = await renderReact(
      React.createElement(CaptureButton, {
        disabled: true,
        isDisabled: true,
        isCapturing: true,
        onCapture: () => {
          triggers += 1;
        },
        onClick: () => {
          triggers += 1;
        },
      }),
    );
    await flushAsync();

    const btn = disabledView.container.querySelector('button')!;
    expect(btn.disabled).toBe(true);
    await clickElement(btn);
    expect(triggers).toBe(0);
    await disabledView.unmount();

    // Also test useCapture ignoring duplicate capture_scheduled while already capturing
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    let sendCount = 0;
    let hookApi: Record<string, unknown> | null = null;

    function DupHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {
          sendCount += 1;
        },
        sendMessage: () => {},
      });
      return React.createElement('div', null, 'dup');
    }

    await renderReact(React.createElement(DupHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;

    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 2000 });
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 2000 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    await flushAsync();
    expect(sendCount).toBe(1);
  });

  it('participant_disconnected mid-countdown aborts active shot safely without capturing or storing partial pair', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    let hookApi: Record<string, unknown> | null = null;

    function AbortHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {},
        sendMessage: () => {},
      });
      return React.createElement('div', null, 'abort');
    }

    await renderReact(React.createElement(AbortHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;
    const abortFn = (hookApi!.abortCapture ??
      hookApi!.handlePeerDisconnected ??
      hookApi!.onParticipantDisconnected) as (() => void) | undefined;
    expect(abortFn, 'useCapture must expose abortCapture / disconnect handler').toBeTruthy();

    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 3000 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    await act(async () => {
      abortFn!();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await flushAsync();

    expect(e2eState.toBlobCalls).toHaveLength(0);
    const pairs = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
    expect(pairs).toHaveLength(0);
  });

  it('frame transfer timeout mid-capture aborts cleanly without advancing shot count or locking future attempts', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    let hookApi: Record<string, unknown> | null = null;

    function TimeoutHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        transferTimeoutMs: 1000,
        sendFrame: async () => {},
        sendMessage: () => {},
      });
      return React.createElement('div', null, 'timeout');
    }

    await renderReact(React.createElement(TimeoutHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;
    const receivePeerFn = (hookApi!.handleRemoteFrame ??
      hookApi!.onRemoteFrame ??
      hookApi!.receivePeerFrame) as ((captureNumber: number, blob: Blob) => void) | undefined;

    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 100 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(e2eState.toBlobCalls.length).toBeGreaterThanOrEqual(1);

    // Peer frame never arrives; advance fake timers past transfer timeout so hook aborts automatically
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await flushAsync();

    expect(Boolean(hookApi!.isCapturing ?? hookApi!.capturing)).toBe(false);
    const pairs = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
    expect(pairs).toHaveLength(0);

    // Subsequent capture_scheduled shot must still run (no permanent lock after timeout)
    const blobCountBeforeRetry = e2eState.toBlobCalls.length;
    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 100 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushAsync();

    expect(e2eState.toBlobCalls.length).toBeGreaterThan(blobCountBeforeRetry);
    if (receivePeerFn) {
      await act(async () => {
        receivePeerFn(1, createTestJpegBlob(1024, 1));
      });
      await flushAsync();
      const pairsAfterRetry = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
      expect(pairsAfterRetry).toHaveLength(1);
    }
  });

  it('unmounting useCapture revokes all created object URLs and zeroes offscreen capture canvases', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const videoEl = document.createElement('video');
    videoEl.srcObject = new MockMediaStream() as unknown as MediaStream;
    let hookApi: Record<string, unknown> | null = null;

    function UnmountHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(videoEl);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {},
        sendMessage: () => {},
      });
      return React.createElement('div', null, 'unmount');
    }

    const view = await renderReact(React.createElement(UnmountHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;
    const receivePeerFn = (hookApi!.handleRemoteFrame ??
      hookApi!.onRemoteFrame ??
      hookApi!.receivePeerFrame) as (captureNumber: number, blob: Blob) => void;

    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() + 50 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    await act(async () => {
      receivePeerFn(1, createTestJpegBlob(1024, 1));
    });
    await flushAsync();

    await view.unmount();
    expect(getActiveObjectUrls()).toHaveLength(0);
    expect(e2eState.canvases.length).toBeGreaterThanOrEqual(1);
    for (const entry of e2eState.canvases) {
      expect(entry.canvas.width).toBe(0);
      expect(entry.canvas.height).toBe(0);
    }
  });

  it('handles past capture_at timestamps immediately without negative timer hang and safely handles zero-dimension video', async () => {
    const capMod = (await import('@/hooks/useCapture')) as {
      useCapture: (opts: Record<string, unknown>) => Record<string, unknown>;
    };

    const zeroVideo = document.createElement('video'); // srcObject null -> videoWidth=0, videoHeight=0
    let hookApi: Record<string, unknown> | null = null;

    function ZeroVideoHarness() {
      const videoRef = React.useRef<HTMLVideoElement | null>(zeroVideo);
      hookApi = capMod.useCapture({
        role: 'host',
        videoRef,
        localVideoRef: videoRef,
        serverOffsetMs: 0,
        sendFrame: async () => {},
        sendMessage: () => {},
      });
      return React.createElement('div', null, 'zero-video');
    }

    await renderReact(React.createElement(ZeroVideoHarness));
    await flushAsync();

    const scheduleFn = (hookApi!.handleCaptureScheduled ??
      hookApi!.onCaptureScheduled ??
      hookApi!.startScheduledCapture) as (ev: { capture_number: number; capture_at: number }) => void;

    // Past capture_at + zero-dimension video must not throw uncaught exceptions
    await act(async () => {
      scheduleFn({ capture_number: 1, capture_at: Date.now() - 2000 });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    await flushAsync();

    const pairs = (hookApi!.capturedPairs ?? hookApi!.pairs ?? hookApi!.frames) as unknown[];
    expect(Array.isArray(pairs)).toBe(true);
    expect(pairs).toHaveLength(0);
    expect(e2eState.toBlobCalls).toHaveLength(0);
  });
});
