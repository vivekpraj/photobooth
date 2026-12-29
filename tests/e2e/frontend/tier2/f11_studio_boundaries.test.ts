import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MockWebSocket,
  cleanupRenderedRoots,
  clickElement,
  createThreeSamplePairs,
  e2eState,
  findButtonByText,
  flushAsync,
  getActiveObjectUrls,
  installE2EMocks,
  mockFetchRoute,
  renderPageComponent,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setInputValue,
  setMockNextNavigation,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F11: 4x4x4 Studio UI & Re-Styling Boundaries', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('ThemeSelector caption input enforces max 60 characters without allowing unbounded overflow', async () => {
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

    const { container } = await renderReact(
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

    const input = container.querySelector('input[type="text"], input:not([type]), textarea') as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
    expect(input, 'ThemeSelector must provide a caption input').not.toBeNull();

    await setInputValue(input!, 'X'.repeat(95));
    await flushAsync();

    expect((currentDesign.caption ?? '').length).toBeLessThanOrEqual(60);
  });

  it('rapid sequential switching across Theme -> Format -> Styling -> Caption preserves sibling layers', async () => {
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

    function StatefulWrapper() {
      const [design, setDesign] = React.useState(currentDesign);
      return React.createElement(ThemeSelector, {
        design,
        designConfig: design,
        value: design,
        onChange: (next: typeof design) => {
          currentDesign = next;
          setDesign(next);
        },
        onDesignChange: (next: typeof design) => {
          currentDesign = next;
          setDesign(next);
        },
      });
    }

    const { container } = await renderReact(React.createElement(StatefulWrapper));
    await flushAsync();

    await clickElement(findButtonByText(container, /retro/i)!);
    await clickElement(findButtonByText(container, /film/i)!);
    await clickElement(findButtonByText(container, /analog/i)!);

    const captionInput = container.querySelector('input[type="text"], input:not([type]), textarea') as
      | HTMLInputElement
      | null;
    if (captionInput) {
      await setInputValue(captionInput, 'Rapid Switch');
    }
    await flushAsync();

    expect(currentDesign.website_theme).toBe('retro');
    expect(currentDesign.photostrip_format).toBe('film_negative');
    expect(currentDesign.visual_styling).toBe('analog_nostalgic');
    if (captionInput) {
      expect(currentDesign.caption).toBe('Rapid Switch');
    }
  });

  it('post-capture re-styling and PNG/JPEG download continue working locally even when WebSocket is disconnected', async () => {
    const stripMod = (await import('@/components/PhotoStrip')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      PhotoStrip?: React.ComponentType<Record<string, unknown>>;
    };
    const PhotoStrip = stripMod.PhotoStrip ?? stripMod.default!;
    const pairs = createThreeSamplePairs(1024);

    // Explicitly no WebSocket connected (peer disconnected post-capture)
    expect(e2eState.webSockets).toHaveLength(0);

    const view = await renderReact(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design: {
          website_theme: 'minimal',
          photostrip_format: 'polaroid',
          visual_styling: 'analog_nostalgic',
          caption: 'Offline Download',
        },
        designConfig: {
          website_theme: 'minimal',
          photostrip_format: 'polaroid',
          visual_styling: 'analog_nostalgic',
          caption: 'Offline Download',
        },
      }),
    );
    await flushAsync(10);

    const pngBtn = findButtonByText(view.container, /png/i);
    const jpgBtn = findButtonByText(view.container, /jpeg|jpg/i);
    expect(pngBtn).not.toBeNull();
    expect(jpgBtn).not.toBeNull();

    await clickElement(pngBtn!);
    await flushAsync(6);
    await clickElement(jpgBtn!);
    await flushAsync(6);

    expect(e2eState.downloadClicks.length).toBeGreaterThanOrEqual(2);
    const downloadNames = e2eState.downloadClicks.map((d) => d.download.toLowerCase());
    expect(downloadNames.some((n) => n.endsWith('.png'))).toBe(true);
    expect(downloadNames.some((n) => /\.jpe?g$/.test(n))).toBe(true);
  });

  it('post-capture re-styling revokes previous preview object URLs and cleans up on unmount', async () => {
    const stripMod = (await import('@/components/PhotoStrip')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      PhotoStrip?: React.ComponentType<Record<string, unknown>>;
    };
    const PhotoStrip = stripMod.PhotoStrip ?? stripMod.default!;
    const pairs = createThreeSamplePairs(1024);

    const view = await renderReact(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design: {
          website_theme: 'darkroom',
          photostrip_format: 'classic',
          visual_styling: 'subtle_elegant',
          caption: 'V1',
        },
        designConfig: {
          website_theme: 'darkroom',
          photostrip_format: 'classic',
          visual_styling: 'subtle_elegant',
          caption: 'V1',
        },
      }),
    );
    await flushAsync(8);

    await view.rerender(
      React.createElement(PhotoStrip, {
        pairs,
        frames: pairs,
        captures: pairs,
        design: {
          website_theme: 'y2k',
          photostrip_format: 'contact_sheet',
          visual_styling: 'rich_expressive',
          caption: 'V2',
        },
        designConfig: {
          website_theme: 'y2k',
          photostrip_format: 'contact_sheet',
          visual_styling: 'rich_expressive',
          caption: 'V2',
        },
      }),
    );
    await flushAsync(8);

    // At most 1 active preview URL should remain alive after re-render
    expect(getActiveObjectUrls().length).toBeLessThanOrEqual(1);

    await view.unmount();
    expect(getActiveObjectUrls()).toHaveLength(0);
  });

  it('sanitizes remote design_updated payload with unknown enum fields or >60-char caption without crashing studio', async () => {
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

    await act(async () => {
      if (ws.readyState === MockWebSocket.CONNECTING) ws.simulateOpen();
      ws.simulateMessage({
        type: 'design_updated',
        design: {
          website_theme: 'unknown_theme',
          photostrip_format: 'bogus_format',
          caption: 'Q'.repeat(120),
        },
      });
    });
    await flushAsync(6);

    expect(container.textContent).toBeTruthy();
    const captionInput = container.querySelector('input[type="text"], input:not([type])') as
      | HTMLInputElement
      | null;
    if (captionInput) {
      expect(captionInput.value.length).toBeLessThanOrEqual(60);
    }
  });
});
