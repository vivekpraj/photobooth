import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MockWebSocket,
  PHOTOSTRIP_FORMATS,
  VISUAL_STYLINGS,
  WEBSITE_THEMES,
  cleanupRenderedRoots,
  clickElement,
  createThreeSamplePairs,
  e2eState,
  findButtonByText,
  flushAsync,
  installE2EMocks,
  mockFetchRoute,
  renderPageComponent,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setInputValue,
  setMockNextNavigation,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F11: 4x4x4 Studio UI, Live Preview & Re-Styling', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('ThemeSelector renders all 4 Website Themes, 4 Formats, 4 Stylings, and Caption input while keeping layers independent', async () => {
    const mod = (await import('@/components/ThemeSelector')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      ThemeSelector?: React.ComponentType<Record<string, unknown>>;
    };
    const ThemeSelector = mod.ThemeSelector ?? mod.default!;
    let currentDesign = {
      website_theme: 'darkroom',
      photostrip_format: 'classic',
      visual_styling: 'subtle_elegant',
      caption: '',
    };

    const { container, rerender } = await renderReact(
      React.createElement(ThemeSelector, {
        design: currentDesign,
        designConfig: currentDesign,
        value: currentDesign,
        onChange: (next: typeof currentDesign) => {
          currentDesign = next;
        },
        onDesignChange: (next: typeof currentDesign) => {
          currentDesign = next;
        },
      }),
    );
    await flushAsync();

    const text = (container.textContent ?? '').toLowerCase();
    for (const label of ['darkroom', 'retro', 'y2k', 'minimal']) {
      expect(text).toContain(label);
    }
    for (const label of ['classic', 'polaroid', 'film', 'contact']) {
      expect(text).toContain(label);
    }
    for (const label of ['subtle', 'rich', 'playful', 'analog']) {
      expect(text).toContain(label);
    }

    // Switch theme -> format & styling must remain unchanged
    const y2kBtn = findButtonByText(container, /y2k/i);
    expect(y2kBtn).not.toBeNull();
    await clickElement(y2kBtn!);
    expect(currentDesign.website_theme).toBe('y2k');
    expect(currentDesign.photostrip_format).toBe('classic');
    expect(currentDesign.visual_styling).toBe('subtle_elegant');

    await rerender(
      React.createElement(ThemeSelector, {
        design: currentDesign,
        designConfig: currentDesign,
        value: currentDesign,
        onChange: (next: typeof currentDesign) => {
          currentDesign = next;
        },
        onDesignChange: (next: typeof currentDesign) => {
          currentDesign = next;
        },
      }),
    );

    // Switch format -> theme & styling remain intact
    const polaroidBtn = findButtonByText(container, /polaroid/i);
    expect(polaroidBtn).not.toBeNull();
    await clickElement(polaroidBtn!);
    expect(currentDesign.website_theme).toBe('y2k');
    expect(currentDesign.photostrip_format).toBe('polaroid');
    expect(currentDesign.visual_styling).toBe('subtle_elegant');
  });

  it('live pre-capture /booth/[roomId] updates UI tokens on DesignConfig change and emits design_updated over WS', async () => {
    setMockNextNavigation({
      pathname: '/booth/ABX729',
      params: { roomId: 'ABX729' },
      search: 'role=host&session_id=host-1',
    });
    mockFetchRoute('GET', '/rooms/ABX729', 200, {
      room_id: 'ABX729',
      status: 'ready',
      occupancy: 2,
      max_participants: 2,
      participants: { host: true, guest: true },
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
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    const boothMod = (await import('@/app/booth/[roomId]/page')) as { default: unknown };
    const { container } = await renderPageComponent(boothMod.default, {
      params: Promise.resolve({ roomId: 'ABX729' }),
    });
    await flushAsync(8);

    const ws: MockWebSocket | undefined = e2eState.webSockets[0];
    expect(ws).toBeTruthy();
    if (ws && ws.readyState === MockWebSocket.CONNECTING) {
      await act(async () => {
        ws.simulateOpen();
      });
      await flushAsync(4);
    }

    const retroBtn = findButtonByText(container, /retro/i);
    expect(retroBtn).not.toBeNull();
    const beforeHtml = container.innerHTML;
    await clickElement(retroBtn!);
    await flushAsync(6);

    const sent = ws!.parsedSentMessages();
    expect(sent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'design_updated',
          design: expect.objectContaining({ website_theme: 'retro' }),
        }),
      ]),
    );
    expect(container.innerHTML).not.toBe(beforeHtml);
  });

  it('incoming design_updated WebSocket event updates local ThemeSelector and booth shell symmetrically', async () => {
    setMockNextNavigation({
      pathname: '/booth/ABX729',
      params: { roomId: 'ABX729' },
      search: 'role=guest&session_id=guest-1',
    });
    mockFetchRoute('GET', '/rooms/ABX729', 200, {
      room_id: 'ABX729',
      status: 'ready',
      occupancy: 2,
      max_participants: 2,
      participants: { host: true, guest: true },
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
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    const boothMod = (await import('@/app/booth/[roomId]/page')) as { default: unknown };
    const { container } = await renderPageComponent(boothMod.default, {
      params: Promise.resolve({ roomId: 'ABX729' }),
    });
    await flushAsync(8);

    const ws = e2eState.webSockets[0];
    expect(ws).toBeTruthy();
    if (ws.readyState === MockWebSocket.CONNECTING) {
      await act(async () => {
        ws.simulateOpen();
      });
      await flushAsync(4);
    }

    const beforeHtml = container.innerHTML;
    const minimalBtn = findButtonByText(container, /minimal/i);
    const filmBtn = findButtonByText(container, /film/i);
    const analogBtn = findButtonByText(container, /analog/i);
    const snapshotBtnState = (btn: HTMLButtonElement | null) =>
      btn
        ? `${btn.className}|${btn.getAttribute('aria-pressed') ?? ''}|${btn.getAttribute('aria-selected') ?? ''}|${btn.getAttribute('data-state') ?? ''}|${btn.getAttribute('data-active') ?? ''}`
        : null;
    const beforeMinimalState = snapshotBtnState(minimalBtn);
    const beforeFilmState = snapshotBtnState(filmBtn);
    const beforeAnalogState = snapshotBtnState(analogBtn);

    await act(async () => {
      ws.simulateMessage({
        type: 'design_updated',
        design: {
          website_theme: 'minimal',
          photostrip_format: 'film_negative',
          visual_styling: 'analog_nostalgic',
          caption: 'Synced Caption',
        },
        updated_by: 'host',
      });
    });
    await flushAsync(6);

    const captionInputs = Array.from(
      container.querySelectorAll('input[type="text"], input:not([type]), textarea'),
    ) as Array<HTMLInputElement | HTMLTextAreaElement>;
    const hasSyncedCaptionInInput = captionInputs.some((el) =>
      el.value.toLowerCase().includes('synced caption'),
    );
    const hasSyncedCaptionInDom = container.innerHTML.toLowerCase().includes('synced caption');
    expect(
      hasSyncedCaptionInInput || hasSyncedCaptionInDom,
      'Expected incoming design_updated caption "Synced Caption" to appear in DOM or caption input',
    ).toBe(true);

    const afterMinimalState = snapshotBtnState(findButtonByText(container, /minimal/i));
    const afterFilmState = snapshotBtnState(findButtonByText(container, /film/i));
    const afterAnalogState = snapshotBtnState(findButtonByText(container, /analog/i));
    const selectionStateChanged =
      beforeMinimalState !== afterMinimalState ||
      beforeFilmState !== afterFilmState ||
      beforeAnalogState !== afterAnalogState;
    expect(
      container.innerHTML !== beforeHtml || selectionStateChanged,
      'Expected incoming design_updated to mutate DOM attributes or active/selected button state',
    ).toBe(true);
  });

  it('PhotoStrip post-capture studio renders composed strip, PNG & JPEG download triggers, and Retake action', async () => {
    const stripMod = (await import('@/components/PhotoStrip')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      PhotoStrip?: React.ComponentType<Record<string, unknown>>;
    };
    const PhotoStrip = stripMod.PhotoStrip ?? stripMod.default!;
    const pairs = createThreeSamplePairs(1024);
    let retakeTriggered = false;

    const { container } = await renderReact(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design: {
          website_theme: 'darkroom',
          photostrip_format: 'classic',
          visual_styling: 'rich_expressive',
          caption: 'Best Night',
        },
        designConfig: {
          website_theme: 'darkroom',
          photostrip_format: 'classic',
          visual_styling: 'rich_expressive',
          caption: 'Best Night',
        },
        onRetake: () => {
          retakeTriggered = true;
        },
      }),
    );
    await flushAsync(10);

    const pngBtn = findButtonByText(container, /png/i);
    const jpgBtn = findButtonByText(container, /jpeg|jpg/i);
    const retakeBtn = findButtonByText(container, /retake/i);

    expect(pngBtn, 'Expected Download PNG button in PhotoStrip').not.toBeNull();
    expect(jpgBtn, 'Expected Download JPEG button in PhotoStrip').not.toBeNull();
    expect(retakeBtn, 'Expected Retake button in PhotoStrip').not.toBeNull();

    await clickElement(pngBtn!);
    await flushAsync(6);
    await clickElement(jpgBtn!);
    await flushAsync(6);
    expect(e2eState.downloadClicks.length).toBeGreaterThanOrEqual(2);
    const downloadNames = e2eState.downloadClicks.map((d) => d.download.toLowerCase());
    expect(downloadNames.some((n) => n.endsWith('.png'))).toBe(true);
    expect(downloadNames.some((n) => /\.jpe?g$/.test(n))).toBe(true);

    await clickElement(retakeBtn!);
    expect(retakeTriggered).toBe(true);
  });

  it('post-capture re-styling (format, visual styling, caption) re-composes PhotoStrip without re-shooting', async () => {
    const stripMod = (await import('@/components/PhotoStrip')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      PhotoStrip?: React.ComponentType<Record<string, unknown>>;
    };
    const PhotoStrip = stripMod.PhotoStrip ?? stripMod.default!;
    const pairs = createThreeSamplePairs(1024);

    let design = {
      website_theme: WEBSITE_THEMES[0],
      photostrip_format: PHOTOSTRIP_FORMATS[0],
      visual_styling: VISUAL_STYLINGS[0],
      caption: 'Shot 1',
    };

    const view = await renderReact(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design,
        designConfig: design,
      }),
    );
    await flushAsync(8);

    const initialDrawCount = e2eState.canvases.reduce(
      (acc, c) => acc + c.ctx.drawImageCalls.length,
      0,
    );

    design = {
      website_theme: 'y2k',
      photostrip_format: 'contact_sheet',
      visual_styling: 'playful_animated',
      caption: 'Re-styled Caption!',
    };
    await view.rerender(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design,
        designConfig: design,
      }),
    );
    await flushAsync(8);

    const updatedDrawCount = e2eState.canvases.reduce(
      (acc, c) => acc + c.ctx.drawImageCalls.length,
      0,
    );
    expect(updatedDrawCount).toBeGreaterThan(initialDrawCount);

    const captionInput = view.container.querySelector('input[type="text"], input:not([type])') as
      | HTMLInputElement
      | null;
    if (captionInput) {
      await setInputValue(captionInput, 'Edited Locally');
      await flushAsync(6);
      expect(captionInput.value).toBe('Edited Locally');
    }
    expect(e2eState.getUserMediaCalls).toHaveLength(0);
  });
});
