import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DATA_CHANNEL_LABEL,
  DEFAULT_STUN_URL,
  MockMediaStream,
  MockRTCDataChannel,
  cleanupRenderedRoots,
  e2eState,
  flushAsync,
  installE2EMocks,
  mockFetchRoute,
  renderReact,
  resetE2EMocks,
  restoreE2EMocks,
  setFetchHandler,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F8: WebRTC & DualCameraGrid Boundaries', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(async () => {
    await cleanupRenderedRoots();
    restoreE2EMocks();
  });

  it('queues remote ICE candidates arriving before setRemoteDescription and flushes them afterwards without InvalidStateError', async () => {
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: DEFAULT_STUN_URL }],
    });
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => {
        handleSignal?: (msg: Record<string, unknown>) => Promise<void> | void;
        handleIceCandidate?: (cand: RTCIceCandidateInit) => Promise<void> | void;
        handleOffer?: (sdp: RTCSessionDescriptionInit) => Promise<void> | void;
      };
    };

    const localStream = new MockMediaStream() as unknown as MediaStream;
    let hookApi: ReturnType<typeof webrtcMod.useWebRTC> | null = null;

    function IceQueueHarness() {
      hookApi = webrtcMod.useWebRTC({
        role: 'guest',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: () => {},
      });
      return React.createElement('div', null, 'ice-queue');
    }

    await renderReact(React.createElement(IceQueueHarness));
    await flushAsync(6);

    const pc = e2eState.peerConnections[0];
    expect(pc.remoteDescription).toBeNull();

    const earlyCandidate = { candidate: 'candidate:early 1 udp 1 127.0.0.1 9999 typ host' };
    if (hookApi?.handleSignal) {
      await hookApi.handleSignal({ type: 'ice_candidate', candidate: earlyCandidate });
    } else if (hookApi?.handleIceCandidate) {
      await hookApi.handleIceCandidate(earlyCandidate);
    }
    expect(pc.addedIceCandidates).toHaveLength(0);

    const offer: RTCSessionDescriptionInit = { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' };
    if (hookApi?.handleSignal) {
      await hookApi.handleSignal({ type: 'offer', sdp: offer, offer });
    } else if (hookApi?.handleOffer) {
      await hookApi.handleOffer(offer);
    }
    await flushAsync(6);

    expect(pc.remoteDescription).not.toBeNull();
    expect(pc.addedIceCandidates.length).toBeGreaterThanOrEqual(1);
  });

  it('falls back cleanly to stun:stun.l.google.com:19302 when /ice-servers returns 500 or fails', async () => {
    setFetchHandler(async () => new Response('Server Error', { status: 500 }));

    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const localStream = new MockMediaStream() as unknown as MediaStream;

    function FallbackHarness() {
      webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: () => {},
      });
      return React.createElement('div', null, 'fallback');
    }

    await renderReact(React.createElement(FallbackHarness));
    await flushAsync(8);

    expect(e2eState.peerConnections.length).toBeGreaterThanOrEqual(1);
    const iceJson = JSON.stringify(e2eState.peerConnections[0].configuration.iceServers ?? []);
    expect(iceJson).toContain(DEFAULT_STUN_URL);
  });

  it('transitions to reconnecting state when ICE connection state becomes disconnected or failed', async () => {
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: DEFAULT_STUN_URL }],
    });
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => {
        connectionState?: string;
        status?: string;
      };
    };

    const localStream = new MockMediaStream() as unknown as MediaStream;
    let stateSnap = '';

    function ReconnectHarness() {
      const rtc = webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: () => {},
      });
      stateSnap = String(rtc.connectionState ?? rtc.status ?? '');
      return React.createElement('div', null, stateSnap);
    }

    await renderReact(React.createElement(ReconnectHarness));
    await flushAsync(6);

    const pc = e2eState.peerConnections[0];
    pc.simulateConnectionState('disconnected', 'disconnected');
    await flushAsync(4);
    expect(stateSnap.toLowerCase()).toMatch(/reconnect|disconnected/);

    pc.simulateConnectionState('failed', 'failed');
    await flushAsync(4);
    expect(stateSnap.toLowerCase()).toMatch(/reconnect|failed|disconnected/);
  });

  it('handles sendFrame when DataChannel is not open and ignores malformed DataChannel chunks without crashing', async () => {
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: DEFAULT_STUN_URL }],
    });
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => {
        sendFrame?: (captureNumber: number, blob: Blob) => Promise<void>;
        sendImage?: (captureNumber: number, blob: Blob) => Promise<void>;
      };
    };
    const localStream = new MockMediaStream() as unknown as MediaStream;
    let rtcApi: ReturnType<typeof webrtcMod.useWebRTC> | null = null;

    function ClosedChannelHarness() {
      rtcApi = webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: () => {},
      });
      return React.createElement('div', null, 'dc-closed');
    }

    await renderReact(React.createElement(ClosedChannelHarness));
    await flushAsync(6);

    const pc = e2eState.peerConnections[0];
    const dc = pc.dataChannels.find((c) => c.label === DATA_CHANNEL_LABEL) as MockRTCDataChannel;
    expect(dc.readyState).not.toBe('open');

    const sender = rtcApi!.sendFrame ?? rtcApi!.sendImage;
    await expect(
      Promise.resolve().then(() => sender!(1, new Blob([new Uint8Array(64)], { type: 'image/jpeg' }))),
    ).rejects.toThrow();

    // Now open DC and feed corrupted bytes -> must not crash channel listener
    dc.simulateOpen();
    expect(() => dc.simulateMessage(new Uint8Array([0x00, 0x01, 0x02]))).not.toThrow();
    expect(() => dc.simulateMessage('{bad-json')).not.toThrow();
  });

  it('unmounting useWebRTC closes DataChannel and RTCPeerConnection cleanly', async () => {
    mockFetchRoute('GET', '/ice-servers', 200, {
      ice_servers: [{ urls: DEFAULT_STUN_URL }],
    });
    const webrtcMod = (await import('@/hooks/useWebRTC')) as {
      useWebRTC: (opts: Record<string, unknown>) => Record<string, unknown>;
    };
    const localStream = new MockMediaStream() as unknown as MediaStream;

    function CleanupHarness() {
      webrtcMod.useWebRTC({
        role: 'host',
        roomId: 'ABX729',
        localStream,
        peerConnected: true,
        sendSignal: () => {},
      });
      return React.createElement('div', null, 'cleanup');
    }

    const view = await renderReact(React.createElement(CleanupHarness));
    await flushAsync(6);

    const pc = e2eState.peerConnections[0];
    const dc = pc.dataChannels[0];
    await view.unmount();

    expect(pc.closed).toBe(true);
    expect(dc.readyState).toBe('closed');
  });
});
