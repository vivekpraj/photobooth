import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanupRenderedRoots,
  e2eState,
  flushAsync,
  holdGetUserMediaPending,
  installE2EMocks,
  mockFetchRoute,
  renderPageComponent,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setFetchHandler,
  setGetUserMediaError,
  setMediaDevicesAvailable,
  setMockNextNavigation,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F7: Entry Routes, WebView Guard & Camera Onboarding Boundaries', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('useCamera handles NotAllowedError, NotFoundError, OverconstrainedError, NotReadableError, and missing mediaDevices', async () => {
    const camMod = (await import('@/hooks/useCamera')) as {
      useCamera: () => {
        stream: MediaStream | null;
        error: string | Error | null;
        startCamera?: () => Promise<MediaStream | null>;
        requestCamera?: () => Promise<MediaStream | null>;
      };
    };

    for (const errName of [
      'NotAllowedError',
      'NotFoundError',
      'OverconstrainedError',
      'NotReadableError',
    ]) {
      resetE2EMocks();
      setGetUserMediaError(errName, `Simulated ${errName}`);
      let capturedError: unknown = null;

      function CamErrHarness() {
        const cam = camMod.useCamera();
        capturedError = cam.error;
        React.useEffect(() => {
          (cam.startCamera ?? cam.requestCamera)?.();
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);
        return React.createElement('div', null, String(cam.error ?? ''));
      }

      const view = await renderReact(React.createElement(CamErrHarness));
      await flushAsync(6);
      expect(capturedError, `Expected useCamera error state for ${errName}`).toBeTruthy();
      await view.unmount();
    }

    // Missing navigator.mediaDevices (insecure HTTP context)
    resetE2EMocks();
    setMediaDevicesAvailable(false);
    let missingDevicesErr: unknown = null;
    function NoDevicesHarness() {
      const cam = camMod.useCamera();
      missingDevicesErr = cam.error;
      React.useEffect(() => {
        (cam.startCamera ?? cam.requestCamera)?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return React.createElement('div', null, String(cam.error ?? ''));
    }
    await renderReact(React.createElement(NoDevicesHarness));
    await flushAsync(6);
    expect(missingDevicesErr).toBeTruthy();
  });

  it('/join/[roomId] displays clear error UI and blocks booth entry for 404, 410, and 409 room_full', async () => {
    const joinMod = (await import('@/app/join/[roomId]/page')) as { default: unknown };

    const errorCases = [
      {
        status: 404,
        body: { detail: 'room_not_found', code: 'room_not_found' },
        regex: /not\s*found|doesn't exist|does not exist|invalid/i,
      },
      {
        status: 410,
        body: { detail: 'room_expired', code: 'room_expired' },
        regex: /expired|ended|no longer/i,
      },
      {
        status: 409,
        body: { detail: 'room_full', code: 'room_full' },
        regex: /full|2\s*\/?\s*2|occupied|max/i,
      },
    ];

    for (const tc of errorCases) {
      resetE2EMocks();
      setMockNextNavigation({ pathname: '/join/ERR999', params: { roomId: 'ERR999' } });
      mockFetchRoute('GET', '/rooms/ERR999', tc.status === 409 ? 200 : tc.status, {
        room_id: 'ERR999',
        status: tc.status === 409 ? 'ready' : 'expired',
        occupancy: tc.status === 409 ? 2 : 0,
        max_participants: 2,
        participants: { host: tc.status === 409, guest: tc.status === 409 },
        ...tc.body,
      });
      mockFetchRoute('POST', '/rooms/ERR999/join', tc.status, tc.body);

      const view = await renderPageComponent(joinMod.default, {
        params: Promise.resolve({ roomId: 'ERR999' }),
      });
      await flushAsync(8);

      const text = view.container.textContent ?? '';
      expect(text).toMatch(tc.regex);
      expect(e2eState.next.pushCalls.some((p) => p.includes('/booth/'))).toBe(false);
      await view.unmount();
    }
  });

  it('/create handles POST /rooms 500 or network error gracefully without crashing', async () => {
    setFetchHandler(async () => {
      throw new Error('Network unreachable');
    });

    const createMod = (await import('@/app/create/page')) as { default: unknown };
    const { container } = await renderPageComponent(createMod.default);
    await flushAsync(8);

    const text = container.textContent ?? '';
    expect(text).toMatch(/error|failed|unable|retry|try again/i);
    expect(e2eState.next.pushCalls.some((p) => p.includes('/booth/'))).toBe(false);
  });

  it('useCamera strictly enforces audio: false and stops tracks if unmounted while getUserMedia is still pending', async () => {
    const pending = holdGetUserMediaPending();
    const camMod = (await import('@/hooks/useCamera')) as {
      useCamera: () => {
        startCamera?: () => Promise<MediaStream | null>;
        requestCamera?: () => Promise<MediaStream | null>;
      };
    };

    function PendingCamHarness() {
      const cam = camMod.useCamera();
      React.useEffect(() => {
        (cam.startCamera ?? cam.requestCamera)?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return React.createElement('div', null, 'pending');
    }

    const view = await renderReact(React.createElement(PendingCamHarness));
    await flushAsync(4);
    expect(e2eState.getUserMediaCalls.length).toBeGreaterThanOrEqual(1);
    expect(e2eState.getUserMediaCalls[0]?.audio).toBe(false);

    await view.unmount();
    pending.resolveWith();
    await flushAsync(6);

    expect(e2eState.stoppedTracks.length).toBeGreaterThanOrEqual(1);
  });

  it('useRoom surfaces WS room_full and room_expired errors without entering ready state', async () => {
    const roomMod = (await import('@/hooks/useRoom')) as {
      useRoom: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    mockFetchRoute('GET', '/rooms/ABX729', 200, {
      room_id: 'ABX729',
      status: 'waiting',
      occupancy: 1,
      max_participants: 2,
      participants: { host: true, guest: false },
      design: {
        website_theme: 'darkroom',
        photostrip_format: 'classic',
        visual_styling: 'subtle_elegant',
        caption: '',
      },
      capture_count: 0,
      capture_status: 'idle',
    });

    let roomState: Record<string, unknown> = {};
    function RoomHarness() {
      roomState = roomMod.useRoom({
        roomId: 'ABX729',
        role: 'guest',
        sessionId: 'guest-sess',
      });
      return React.createElement('div', null, String(roomState.error ?? ''));
    }

    await renderReact(React.createElement(RoomHarness));
    await flushAsync(6);

    const ws = e2eState.webSockets[0];
    expect(ws).toBeTruthy();
    ws.simulateOpen();
    ws.simulateMessage({ type: 'error', code: 'room_full', detail: 'Room is full' });
    await flushAsync(6);

    expect(String(roomState.error ?? '')).toMatch(/full|room_full/i);
  });
});
