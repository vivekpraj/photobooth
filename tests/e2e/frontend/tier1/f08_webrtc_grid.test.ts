import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DATA_CHANNEL_LABEL,
  DEFAULT_STUN_URL,
  MAX_CHUNK_BYTES,
  MockMediaStream,
  MockRTCDataChannel,
  MockRTCPeerConnection,
  cleanupRenderedRoots,
  e2eState,
  flushAsync,
  installE2EMocks,
  mockFetchRoute,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setViewportSize,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F8: WebRTC P2P & DualCameraGrid', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [
        { urls: DEFAULT_STUN_URL },
        { urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' },
      ],
    });
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('useWebRTC initializes RTCPeerConnection with STUN/TURN, adds local tracks, and host creates ordered "photobooth-frames" DataChannel + offer', async () => {
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const sentSignals: Array<Record<string, unknown>> = [];
    const localStream = new MockMediaStream() as unknown as MediaStream;

    function HostHarness() {
      webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        partnerJoined: true,
        sendSignal: (msg: Record<string, unknown>) => sentSignals.push(msg),
        sendMessage: (msg: Record<string, unknown>) => sentSignals.push(msg),
      });
      return React.createElement('div', null, 'host');
    }

    await renderReact(React.createElement(HostHarness));
    await flushAsync(8);

    expect(e2eState.peerConnections.length).toBeGreaterThanOrEqual(1);
    const pc = e2eState.peerConnections[0];
    const iceJson = JSON.stringify(pc.configuration.iceServers ?? []);
    expect(iceJson).toContain(DEFAULT_STUN_URL);
    expect(pc.addedTracks.length).toBeGreaterThanOrEqual(1);

    const dc = pc.dataChannels.find((c) => c.label === DATA_CHANNEL_LABEL);
    expect(dc, 'Host must create "photobooth-frames" DataChannel').toBeTruthy();
    expect(dc!.ordered).toBe(true);
    expect(sentSignals.some((s) => s.type === 'offer')).toBe(true);
  });

  it('useWebRTC guest acts as Answerer on remote offer, handles ondatachannel, and relays ICE candidates', async () => {
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => {
        handleSignal?: (msg: Record<string, unknown>) => Promise<void> | void;
        handleOffer?: (sdp: RTCSessionDescriptionInit) => Promise<void> | void;
        handleIceCandidate?: (cand: RTCIceCandidateInit) => Promise<void> | void;
      };
    };
    const sentSignals: Array<Record<string, unknown>> = [];
    const localStream = new MockMediaStream() as unknown as MediaStream;
    let hookApi: ReturnType<typeof webrtcMod.useWebRTC> | null = null;

    function GuestHarness() {
      hookApi = webrtcMod.useWebRTC({
        role: 'guest',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: (msg: Record<string, unknown>) => sentSignals.push(msg),
        sendMessage: (msg: Record<string, unknown>) => sentSignals.push(msg),
      });
      return React.createElement('div', null, 'guest');
    }

    await renderReact(React.createElement(GuestHarness));
    await flushAsync(6);

    const pc = e2eState.peerConnections[0];
    expect(pc).toBeTruthy();

    const remoteOffer: RTCSessionDescriptionInit = { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' };
    if (hookApi?.handleSignal) {
      await hookApi.handleSignal({ type: 'offer', sdp: remoteOffer, offer: remoteOffer });
    } else if (hookApi?.handleOffer) {
      await hookApi.handleOffer(remoteOffer);
    }
    await flushAsync(6);

    expect(pc.remoteDescription?.type).toBe('offer');
    expect(sentSignals.some((s) => s.type === 'answer')).toBe(true);

    const incomingChannel = new MockRTCDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
    pc.simulateIncomingDataChannel(incomingChannel);
    incomingChannel.simulateOpen();

    pc.simulateIceCandidate({ candidate: 'candidate:1 1 udp 2122260223 127.0.0.1 5000 typ host' });
    await flushAsync(4);
    expect(sentSignals.some((s) => s.type === 'ice_candidate')).toBe(true);
  });

  it('useWebRTC transfers multi-KB frame in <=16384-byte chunks with DB headers and emits image_received ack on receipt', async () => {
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => {
        sendFrame?: (captureNumber: number, blob: Blob) => Promise<void>;
        sendImage?: (captureNumber: number, blob: Blob) => Promise<void>;
      };
    };
    const chunkMod = (await import('@/lib/chunkTransfer')) as {
      chunkFrame?: (buf: Uint8Array, n: number, role: number) => Uint8Array[];
      encodeChunks?: (buf: Uint8Array, n: number, role: number) => Uint8Array[];
    };

    const receivedFrames: Array<{ captureNumber: number; blob: Blob | Uint8Array }> = [];
    const localStream = new MockMediaStream() as unknown as MediaStream;
    let hostApi: ReturnType<typeof webrtcMod.useWebRTC> | null = null;

    function HostHarness() {
      hostApi = webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        sendSignal: () => {},
        onFrameReceived: (captureNumber: number, data: Blob | Uint8Array) => {
          receivedFrames.push({ captureNumber, blob: data });
        },
      });
      return React.createElement('div', null, 'host');
    }

    await renderReact(React.createElement(HostHarness));
    await flushAsync(6);

    const pc: MockRTCPeerConnection = e2eState.peerConnections[0];
    const hostDc = pc.dataChannels.find((c) => c.label === DATA_CHANNEL_LABEL)!;
    const peerDc = new MockRTCDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
    hostDc.linkPeer(peerDc);
    hostDc.simulateOpen();
    peerDc.simulateOpen();
    await flushAsync(4);

    // Send 36 KB frame from host -> peer
    const bytes = new Uint8Array(36 * 1024).fill(0x5a);
    const jpegBlob = new Blob([bytes], { type: 'image/jpeg' });
    const sender = hostApi!.sendFrame ?? hostApi!.sendImage;
    expect(sender, 'useWebRTC must expose sendFrame/sendImage').toBeTruthy();
    await sender!(1, jpegBlob);
    await flushAsync(6);

    const binarySent = hostDc.sentPayloads.filter((p) => typeof p !== 'string') as ArrayBuffer[];
    expect(binarySent.length).toBe(3);
    for (const pkt of binarySent) {
      expect(pkt.byteLength).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
      const u8 = new Uint8Array(pkt);
      expect(u8[0]).toBe(0x44);
      expect(u8[1]).toBe(0x42);
    }

    // Now simulate peer sending chunked frame to host and verify image_received ack
    const chunkFn = chunkMod.chunkFrame ?? chunkMod.encodeChunks!;
    const guestPayload = new Uint8Array(20 * 1024).fill(0x7c);
    const guestChunks = chunkFn(guestPayload, 1, 1);
    for (const c of guestChunks) {
      hostDc.simulateMessage(c);
    }
    await flushAsync(6);

    const ackStrings = hostDc.sentPayloads.filter((p) => typeof p === 'string') as string[];
    const acks = ackStrings.map((s) => JSON.parse(s) as Record<string, unknown>);
    expect(acks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'image_received', captureNumber: 1 }),
      ]),
    );
    expect(receivedFrames.length).toBeGreaterThanOrEqual(1);
  });

  it('DualCameraGrid always places Host=Left and Guest=Right on BOTH host and guest screens with scaleX(-1)', async () => {
    const gridMod = (await import('@/components/DualCameraGrid')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      DualCameraGrid?: React.ComponentType<Record<string, unknown>>;
    };
    const DualCameraGrid = gridMod.DualCameraGrid ?? gridMod.default!;
    const hostStream = new MockMediaStream() as unknown as MediaStream;
    const guestStream = new MockMediaStream() as unknown as MediaStream;

    // Host screen: Left = You (host), Right = Partner (guest)
    const hostView = await renderReact(
      React.createElement(DualCameraGrid, {
        role: 'host',
        localStream: hostStream,
        remoteStream: guestStream,
        connectionState: 'live',
      }),
    );
    await flushAsync(4);

    const assertMirrored = (video: HTMLVideoElement, label: string) => {
      const chain: Array<HTMLElement | null> = [
        video,
        video.parentElement,
        video.parentElement?.parentElement ?? null,
      ];
      const combined = chain
        .filter(Boolean)
        .map(
          (el) =>
            `${el!.getAttribute('style') ?? ''} ${el!.style?.transform ?? ''} ${el!.className ?? ''}`,
        )
        .join(' ');
      expect(combined, `Expected horizontal mirror parity on ${label}`).toMatch(
        /scaleX\(-1\)|-scale-x-100|scale-x-\[-1\]/,
      );
    };

    const hostVideos = Array.from(hostView.container.querySelectorAll('video')) as HTMLVideoElement[];
    expect(hostVideos.length).toBe(2);
    expect(hostVideos[0].srcObject).toBe(hostStream);
    expect(hostVideos[1].srcObject).toBe(guestStream);
    assertMirrored(hostVideos[0], 'host screen left cell (Host)');
    assertMirrored(hostVideos[1], 'host screen right cell (Guest)');

    // Guest screen: Left = Partner (host/remote), Right = You (guest/local)
    const guestView = await renderReact(
      React.createElement(DualCameraGrid, {
        role: 'guest',
        localStream: guestStream,
        remoteStream: hostStream,
        connectionState: 'live',
      }),
    );
    await flushAsync(4);

    const guestVideos = Array.from(guestView.container.querySelectorAll('video')) as HTMLVideoElement[];
    expect(guestVideos.length).toBe(2);
    expect(guestVideos[0].srcObject).toBe(hostStream);
    expect(guestVideos[1].srcObject).toBe(guestStream);
    assertMirrored(guestVideos[0], 'guest screen left cell (Host)');
    assertMirrored(guestVideos[1], 'guest screen right cell (Guest)');
  });

  it('DualCameraGrid stays side-by-side (2 columns) on portrait mobile (375x667) and renders connection states', async () => {
    setViewportSize(375, 667);
    const gridMod = (await import('@/components/DualCameraGrid')) as {
      default?: React.ComponentType<Record<string, unknown>>;
      DualCameraGrid?: React.ComponentType<Record<string, unknown>>;
    };
    const DualCameraGrid = gridMod.DualCameraGrid ?? gridMod.default!;
    const localStream = new MockMediaStream() as unknown as MediaStream;

    const states = ['waiting', 'connecting', 'live', 'reconnecting'];
    for (const connectionState of states) {
      const view = await renderReact(
        React.createElement(DualCameraGrid, {
          role: 'host',
          localStream,
          remoteStream: connectionState === 'live' ? (new MockMediaStream() as unknown as MediaStream) : null,
          connectionState,
        }),
      );
      await flushAsync(3);

      const videos = Array.from(view.container.querySelectorAll('video')) as HTMLVideoElement[];
      expect(videos).toHaveLength(2);

      // Find the Lowest Common Ancestor (LCA) container that directly lays out BOTH video feeds
      const layoutAncestors: HTMLElement[] = [];
      let cursor: HTMLElement | null = videos[0].parentElement;
      while (cursor && view.container.contains(cursor)) {
        if (cursor.contains(videos[1])) {
          layoutAncestors.push(cursor);
        }
        cursor = cursor.parentElement;
      }
      expect(layoutAncestors.length).toBeGreaterThanOrEqual(1);

      const gridContainer = layoutAncestors[0];
      const tokens = (gridContainer.className ?? '').split(/\s+/).filter(Boolean);
      const inlineCols = gridContainer.style?.gridTemplateColumns ?? '';
      const inlineColsTokens = inlineCols.trim().split(/\s+/).filter(Boolean);
      const inlineDir = gridContainer.style?.flexDirection ?? '';
      const inlineDisplay = gridContainer.style?.display ?? '';

      const isVerticalGridInline = inlineColsTokens.length === 1;
      const isVerticalFlexInline = inlineDir === 'column' || inlineDir === 'column-reverse';
      expect(
        tokens.includes('grid-cols-1') ||
          tokens.includes('flex-col') ||
          tokens.includes('flex-col-reverse') ||
          isVerticalGridInline ||
          isVerticalFlexInline,
        `Mobile 375x667 camera LCA must not stack vertically (class="${gridContainer.className}", style="${gridContainer.getAttribute('style') ?? ''}")`,
      ).toBe(false);

      const hasTwoColClass =
        tokens.includes('grid-cols-2') ||
        tokens.includes('grid-cols-[1fr_1fr]') ||
        tokens.includes('grid-flow-col');
      const hasFlexRow =
        tokens.includes('flex-row') ||
        (tokens.includes('flex') &&
          !tokens.includes('flex-col') &&
          !tokens.includes('flex-col-reverse'));
      const hasTwoColInline =
        /repeat\(\s*2\b/.test(inlineCols) ||
        inlineColsTokens.length === 2 ||
        (inlineDisplay === 'flex' && !isVerticalFlexInline);
      const hasSideBySide = hasTwoColClass || hasTwoColInline || hasFlexRow;
      expect(
        hasSideBySide,
        `Expected genuinely side-by-side 2-column layout on LCA at 375x667 portrait mobile; lcaClass="${gridContainer.className}", html=${view.container.innerHTML}`,
      ).toBe(true);

      expect(view.container.textContent?.toLowerCase()).toContain(
        connectionState === 'waiting' ? 'waiting' : connectionState,
      );
      await view.unmount();
    }
  });
});
