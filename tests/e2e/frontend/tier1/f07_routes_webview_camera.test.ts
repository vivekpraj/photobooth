import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FR_6_1_PRIVACY_NOTICE,
  cleanupRenderedRoots,
  clickElement,
  e2eState,
  findButtonByText,
  flushAsync,
  installE2EMocks,
  mockFetchRoute,
  renderPageComponent,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setMockNextNavigation,
  setMockUserAgent,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F7: Entry Routes, WebView Guard & Camera Onboarding', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('landing route (/) renders DualBooth Create Booth CTA and zero-storage privacy overview', async () => {
    const pageMod = (await import('@/app/page')) as { default: unknown };
    const { container } = await renderPageComponent(pageMod.default);
    await flushAsync();

    const text = container.textContent ?? '';
    expect(text.toLowerCase()).toContain('dualbooth');
    expect(text).toMatch(/create\s*booth|create\s*room|start/i);

    const createLink = container.querySelector('a[href*="/create"]');
    const createBtn = findButtonByText(container, /create/i);
    expect(Boolean(createLink || createBtn)).toBe(true);
  });

  it('/create creates a room via POST /rooms, displays room_id, copyable invite link, FR-6.1 notice, and FaceTime tip', async () => {
    mockFetchRoute('POST', '/rooms', 201, {
      room_id: 'ABX729',
      invite_url: 'http://localhost:3000/join/ABX729',
      status: 'created',
      role: 'host',
      session_id: 'host-sess-123',
      design: {
        website_theme: 'darkroom',
        photostrip_format: 'classic',
        visual_styling: 'subtle_elegant',
        caption: '',
      },
      created_at: Date.now(),
      expires_at: Date.now() + 3600_000,
    });

    const createMod = (await import('@/app/create/page')) as { default: unknown };
    const { container } = await renderPageComponent(createMod.default);
    await flushAsync(6);

    const createBtn = findButtonByText(container, /create|start|generate/i);
    if (createBtn && !container.textContent?.includes('ABX729')) {
      await clickElement(createBtn);
      await flushAsync(6);
    }

    const postCall = e2eState.fetchCalls.find(
      (c) => c.method === 'POST' && c.url.includes('/rooms'),
    );
    expect(postCall, 'Expected POST /rooms call on /create').toBeTruthy();

    const text = container.textContent ?? '';
    expect(text).toContain('ABX729');
    expect(text).toContain(FR_6_1_PRIVACY_NOTICE);
    expect(text.toLowerCase()).toContain('facetime');
  });

  it('/join/[roomId] in native browser displays FR-6.1 privacy notice, requests front camera (audio:false), and joins as guest', async () => {
    setMockNextNavigation({ pathname: '/join/ABX729', params: { roomId: 'ABX729' } });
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
      created_at: Date.now(),
      expires_at: Date.now() + 3600_000,
    });
    mockFetchRoute('POST', '/rooms/ABX729/join', 200, {
      room_id: 'ABX729',
      role: 'guest',
      session_id: 'guest-sess-456',
      status: 'connecting',
      design: {
        website_theme: 'darkroom',
        photostrip_format: 'classic',
        visual_styling: 'subtle_elegant',
        caption: '',
      },
      capture_count: 0,
      expires_at: Date.now() + 3600_000,
    });

    const joinMod = (await import('@/app/join/[roomId]/page')) as { default: unknown };
    const { container } = await renderPageComponent(joinMod.default, {
      params: Promise.resolve({ roomId: 'ABX729' }),
    });
    await flushAsync(6);

    expect(container.textContent).toContain(FR_6_1_PRIVACY_NOTICE);

    const allowBtn = findButtonByText(container, /allow|camera|enable/i);
    if (allowBtn) {
      await clickElement(allowBtn);
      await flushAsync(6);
    }

    expect(e2eState.getUserMediaCalls.length).toBeGreaterThanOrEqual(1);
    const lastConstraints = e2eState.getUserMediaCalls[e2eState.getUserMediaCalls.length - 1];
    expect(lastConstraints?.audio).toBe(false);
    expect(JSON.stringify(lastConstraints?.video)).toContain('user');

    const joinBtn = findButtonByText(container, /join|enter\s*booth/i);
    if (joinBtn) {
      await clickElement(joinBtn);
      await flushAsync(6);
    }

    const joinPost = e2eState.fetchCalls.find(
      (c) => c.method === 'POST' && c.url.includes('/rooms/ABX729/join'),
    );
    expect(joinPost, 'Expected POST /rooms/ABX729/join call').toBeTruthy();
  });

  it('/join/[roomId] inside Instagram/TikTok/Snapchat WebView renders "Open in Safari / Chrome" preserving full room URL', async () => {
    setMockUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/21E219 Instagram 324.0.0.21.97',
    );
    window.history.replaceState({}, '', '/join/ABX729?utm=ig');
    setMockNextNavigation({
      pathname: '/join/ABX729',
      params: { roomId: 'ABX729' },
      search: 'utm=ig',
    });

    const joinMod = (await import('@/app/join/[roomId]/page')) as { default: unknown };
    const { container } = await renderPageComponent(joinMod.default, {
      params: Promise.resolve({ roomId: 'ABX729' }),
    });
    await flushAsync(6);

    const text = container.textContent ?? '';
    expect(text).toMatch(/Open in Safari\s*\/\s*Chrome|Open in Safari|Open in Chrome/i);

    const copyBtn = findButtonByText(container, /copy/i);
    if (copyBtn) {
      await clickElement(copyBtn);
      await flushAsync(2);
    }

    const linkHrefs = Array.from(container.querySelectorAll('a')).map(
      (a) => a.getAttribute('href') ?? '',
    );
    const inputValues = Array.from(
      container.querySelectorAll('input, textarea'),
    ).map((el) => (el as HTMLInputElement | HTMLTextAreaElement).value ?? '');
    const urlSurfaces = [text, ...linkHrefs, ...inputValues, ...e2eState.clipboardWrites];

    expect(
      urlSurfaces.some(
        (s) => s.includes('/join/ABX729?utm=ig') || (s.includes('/join/ABX729') && s.includes('utm=ig')),
      ),
      `Expected WebView handoff UI to preserve full room URL with ?utm=ig; saw: ${JSON.stringify(urlSurfaces)}`,
    ).toBe(true);
    expect(e2eState.getUserMediaCalls).toHaveLength(0);
  });

  it('useCamera + CameraPreview attach stream to muted playsInline mirrored <video> and stop tracks on unmount', async () => {
    const camHookMod = (await import('@/hooks/useCamera')) as {
      useCamera: () => {
        stream: MediaStream | null;
        startCamera?: () => Promise<MediaStream | null>;
        requestCamera?: () => Promise<MediaStream | null>;
        stopCamera?: () => void;
      };
    };
    const previewMod = (await import('@/components/CameraPreview')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      CameraPreview?: React.ComponentType<Record<string, unknown>>;
    };
    const CameraPreview = previewMod.CameraPreview ?? previewMod.default!;

    function Harness() {
      const cam = camHookMod.useCamera();
      React.useEffect(() => {
        const starter = cam.startCamera ?? cam.requestCamera;
        starter?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return React.createElement(CameraPreview, {
        stream: cam.stream,
        mediaStream: cam.stream,
        mirrored: true,
        isMirrored: true,
        label: 'You',
      });
    }

    const { container, unmount } = await renderReact(React.createElement(Harness));
    await flushAsync(6);

    expect(e2eState.getUserMediaCalls.length).toBeGreaterThanOrEqual(1);
    expect(e2eState.getUserMediaCalls[0]?.audio).toBe(false);

    const video = container.querySelector('video') as HTMLVideoElement | null;
    expect(video).not.toBeNull();
    expect(video!.muted).toBe(true);
    expect(video!.playsInline || video!.hasAttribute('playsinline')).toBe(true);

    const styleOrClass = `${video!.getAttribute('style') ?? ''} ${video!.className} ${
      video!.parentElement?.className ?? ''
    }`;
    expect(styleOrClass).toMatch(/scaleX\(-1\)|-scale-x-100|scale-x-\[-1\]/);

    await unmount();
    expect(e2eState.stoppedTracks.length).toBeGreaterThanOrEqual(1);
  });
});
