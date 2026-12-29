import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CHUNK_HEADER_BYTES,
  MAX_CHUNK_BYTES,
  MAX_CHUNK_PAYLOAD_BYTES,
  MockWebSocket,
  e2eState,
  installE2EMocks,
  pickExport,
  resetE2EMocks,
  restoreE2EMocks,
} from '../../helpers/e2eMocks';

describe('Tier 2 — F6: Pure Core Libs Boundary & Error Handling', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(() => {
    restoreE2EMocks();
  });

  it('captureSync handles empty samples, negative RTTs, extreme 5000ms RTT outliers, negative drift, and past capture_at', async () => {
    const mod = (await import('@/lib/captureSync')) as Record<string, unknown>;
    const computeOffset = pickExport<
      (samples: Array<Record<string, number>>) => number
    >(
      mod,
      [
        'calculateServerOffsetMs',
        'computeServerOffsetMs',
        'estimateServerOffset',
        'computeClockOffset',
        'getServerOffsetMs',
        'estimateOffsetMs',
      ],
      '@/lib/captureSync',
    );
    const calcDelay = pickExport<
      (captureAt: number, offsetMs: number, nowMs?: number) => number
    >(
      mod,
      [
        'getCaptureDelayMs',
        'computeCaptureDelayMs',
        'calculateCaptureDelay',
        'getTimeUntilCapture',
        'msUntilCapture',
      ],
      '@/lib/captureSync',
    );

    // Empty samples => 0 (never NaN/Infinity)
    expect(computeOffset([])).toBe(0);

    // Negative RTT sample => safely ignored/0
    const negRttOffset = computeOffset([
      {
        client_sent_at: 2000,
        clientSentAt: 2000,
        server_time: 3000,
        serverTime: 3000,
        client_received_at: 1000,
        clientReceivedAt: 1000,
        received_at: 1000,
        receivedAt: 1000,
      },
    ]);
    expect(Number.isFinite(negRttOffset)).toBe(true);

    // Outlier rejection: RTTs [20, 22, 24, 21, 5000] with skewed outlier offset (+90000ms)
    const base = 1_700_000_000_000;
    const trueOffset = -3_600_000; // negative 1-hour client ahead drift
    const samples = [
      { rtt: 20, offset: trueOffset },
      { rtt: 22, offset: trueOffset },
      { rtt: 24, offset: trueOffset },
      { rtt: 21, offset: trueOffset },
      { rtt: 5000, offset: 90_000 },
    ].map((item, i) => {
      const sent = base + i * 1000;
      const recv = sent + item.rtt;
      const srv = sent + item.rtt / 2 + item.offset;
      return {
        client_sent_at: sent,
        clientSentAt: sent,
        server_time: srv,
        serverTime: srv,
        client_received_at: recv,
        clientReceivedAt: recv,
        received_at: recv,
        receivedAt: recv,
      };
    });

    const computed = computeOffset(samples);
    expect(Math.abs(computed - trueOffset)).toBeLessThanOrEqual(50);

    // Past capture_at => 0ms delay (never negative)
    expect(calcDelay(base - 5000, 0, base)).toBe(0);
  });

  it('chunkTransfer enforces exact payload boundaries (1, 16371, 16372, 16373, and 0 bytes)', async () => {
    const mod = (await import('@/lib/chunkTransfer')) as Record<string, unknown>;
    const chunkFn = pickExport<
      (
        payload: Uint8Array | ArrayBuffer,
        captureNumber: number,
        senderRole?: number | 'host' | 'guest',
      ) => Uint8Array[]
    >(
      mod,
      ['chunkFrame', 'encodeChunks', 'splitIntoChunks', 'createFrameChunks'],
      '@/lib/chunkTransfer',
    );

    const oneByte = chunkFn(new Uint8Array([0xaa]), 1, 0);
    expect(oneByte).toHaveLength(1);
    expect(oneByte[0].byteLength).toBe(CHUNK_HEADER_BYTES + 1);

    const maxMinusOne = chunkFn(new Uint8Array(MAX_CHUNK_PAYLOAD_BYTES - 1), 1, 0);
    expect(maxMinusOne).toHaveLength(1);
    expect(maxMinusOne[0].byteLength).toBe(MAX_CHUNK_BYTES - 1);

    const exactOneChunk = chunkFn(new Uint8Array(MAX_CHUNK_PAYLOAD_BYTES), 1, 1);
    expect(exactOneChunk).toHaveLength(1);
    expect(exactOneChunk[0].byteLength).toBe(MAX_CHUNK_BYTES);

    const twoChunks = chunkFn(new Uint8Array(MAX_CHUNK_PAYLOAD_BYTES + 1), 3, 1);
    expect(twoChunks).toHaveLength(2);
    expect(twoChunks[0].byteLength).toBe(MAX_CHUNK_BYTES);
    expect(twoChunks[1].byteLength).toBe(CHUNK_HEADER_BYTES + 1);

    // 0-byte boundary must either throw deterministically or return a valid 1-chunk header without hanging
    try {
      const zeroRes = chunkFn(new Uint8Array(0), 1, 0);
      expect(Array.isArray(zeroRes)).toBe(true);
      if (zeroRes.length > 0) {
        expect(zeroRes[0].byteLength).toBe(CHUNK_HEADER_BYTES);
      }
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
    }
  });

  it('chunkTransfer reassembles out-of-order & duplicate chunks while rejecting corrupted headers', async () => {
    const mod = (await import('@/lib/chunkTransfer')) as Record<string, unknown>;
    const chunkFn = pickExport<
      (
        payload: Uint8Array | ArrayBuffer,
        captureNumber: number,
        senderRole?: number | 'host' | 'guest',
      ) => Uint8Array[]
    >(
      mod,
      ['chunkFrame', 'encodeChunks', 'splitIntoChunks', 'createFrameChunks'],
      '@/lib/chunkTransfer',
    );
    const ReassemblerCtor = mod.ChunkReassembler as
      | (new () => {
          addChunk: (chunk: Uint8Array | ArrayBuffer) => {
            payload?: Uint8Array;
            data?: Uint8Array;
          } | null;
        })
      | undefined;
    const reassembleFn = mod.reassembleChunks as
      | ((chunks: Array<Uint8Array | ArrayBuffer>) => Uint8Array | { payload?: Uint8Array })
      | undefined;

    const payload = new Uint8Array(35_000);
    for (let i = 0; i < payload.length; i += 1) payload[i] = i & 0xff;
    const chunks = chunkFn(payload, 2, 1); // 3 chunks
    expect(chunks).toHaveLength(3);

    // Out-of-order + duplicate arrival: [2, 0, 0, 1]
    const disordered = [chunks[2], chunks[0], chunks[0], chunks[1]];
    let out: Uint8Array | null = null;
    if (ReassemblerCtor) {
      const r = new ReassemblerCtor();
      for (const c of disordered) {
        const res = r.addChunk(c);
        if (res && (res.payload || res.data || res instanceof Uint8Array)) {
          out = res instanceof Uint8Array ? res : (res.payload ?? res.data ?? null);
        }
      }
    } else if (reassembleFn) {
      const res = reassembleFn(disordered);
      out = res instanceof Uint8Array ? res : (res.payload ?? null);
    }
    expect(out).not.toBeNull();
    expect(Buffer.from(out!).equals(Buffer.from(payload))).toBe(true);

    // Corrupted headers must reject cleanly
    const parseOrFeed = (bad: Uint8Array) => {
      if (ReassemblerCtor) {
        const r = new ReassemblerCtor();
        return r.addChunk(bad);
      }
      if (reassembleFn) {
        return reassembleFn([bad]);
      }
      throw new Error('No reassembler export');
    };

    const truncated = new Uint8Array(6);
    const badMagic = new Uint8Array(chunks[0]);
    badMagic[0] = 0x00;
    badMagic[1] = 0x00;

    const badIndex = new Uint8Array(chunks[0]);
    new DataView(badIndex.buffer, badIndex.byteOffset).setUint32(4, 99, false);

    const zeroTotal = new Uint8Array(chunks[0]);
    new DataView(zeroTotal.buffer, zeroTotal.byteOffset).setUint32(8, 0, false);

    const badCaptureNum = new Uint8Array(chunks[0]);
    badCaptureNum[2] = 9;

    const badRole = new Uint8Array(chunks[0]);
    badRole[3] = 5;

    for (const malformed of [truncated, badMagic, badIndex, zeroTotal, badCaptureNum, badRole]) {
      expect(() => parseOrFeed(malformed)).toThrow();
    }
  });

  it('designConfig validates/sanitizes unknown enums, enforces 60-char caption limit, and preserves unicode/emoji', async () => {
    const mod = (await import('@/lib/designConfig')) as Record<string, unknown>;
    const resolveTokens = pickExport<
      (config: Record<string, unknown>) => Record<string, unknown>
    >(
      mod,
      [
        'resolveDesignTokens',
        'getDesignTokens',
        'resolveDesignConfig',
        'getThemeAndStyleTokens',
        'buildDesignTokens',
      ],
      '@/lib/designConfig',
    );
    const normalize = (mod.normalizeDesignConfig ??
      mod.sanitizeDesignConfig ??
      mod.validateDesignConfig ??
      mod.parseDesignConfig) as ((cfg: Record<string, unknown>) => Record<string, unknown>) | undefined;

    const longCaption = 'A'.repeat(120);
    const emojiCaption = 'Tokyo 📸✨ Seoul';

    if (normalize) {
      const sanitized = normalize({
        website_theme: 'nonexistent_theme',
        photostrip_format: 'invalid_format',
        visual_styling: 'invalid_style',
        caption: longCaption,
      });
      expect(['darkroom', 'retro', 'y2k', 'minimal']).toContain(sanitized.website_theme);
      expect(['classic', 'polaroid', 'film_negative', 'contact_sheet']).toContain(
        sanitized.photostrip_format,
      );
      expect([
        'subtle_elegant',
        'rich_expressive',
        'playful_animated',
        'analog_nostalgic',
      ]).toContain(sanitized.visual_styling);
      expect(String(sanitized.caption ?? '').length).toBeLessThanOrEqual(60);

      const emojiRes = normalize({
        website_theme: 'y2k',
        photostrip_format: 'polaroid',
        visual_styling: 'playful_animated',
        caption: emojiCaption,
      });
      expect(emojiRes.caption).toBe(emojiCaption);
    } else {
      // If only resolver exists, ensure invalid input either throws or resolves valid fallback without crashing
      try {
        const res = resolveTokens({
          website_theme: 'unknown',
          photostrip_format: 'unknown',
          visual_styling: 'unknown',
          caption: longCaption,
        });
        expect(res).toBeTruthy();
      } catch (err) {
        expect(err).toBeInstanceOf(Error);
      }
    }
  });

  it('webview & websocket handle empty UAs, malformed JSON frames, fatal room_full close, and send-while-closed safely', async () => {
    const wvMod = (await import('@/lib/webview')) as Record<string, unknown>;
    const detectWebView = pickExport<(ua?: string) => unknown>(
      wvMod,
      ['isInAppWebView', 'detectInAppWebView', 'detectWebView', 'checkInAppBrowser'],
      '@/lib/webview',
    );
    const check = (ua?: string) => {
      const res = detectWebView(ua);
      return typeof res === 'boolean'
        ? res
        : Boolean((res as Record<string, unknown>)?.isInAppWebView ?? (res as Record<string, unknown>)?.isWebView);
    };
    expect(check('')).toBe(false);
    expect(check('   ')).toBe(false);
    expect(check(undefined)).toBe(false);

    const wsMod = (await import('@/lib/websocket')) as Record<string, unknown>;
    const ClientOrFactory = pickExport<
      | (new (o: Record<string, unknown>) => {
          connect?: () => void;
          send: (m: Record<string, unknown>) => void;
          close: () => void;
        })
      | ((o: Record<string, unknown>) => {
          connect?: () => void;
          send: (m: Record<string, unknown>) => void;
          close: () => void;
        })
    >(
      wsMod,
      ['BoothWebSocketClient', 'DualBoothWebSocket', 'WebSocketClient', 'createBoothWebSocket'],
      '@/lib/websocket',
    );

    const errors: unknown[] = [];
    const opts = {
      roomId: 'ABX729',
      role: 'guest',
      sessionId: 's1',
      url: 'ws://localhost:8000/ws/ABX729?role=guest&session_id=s1',
      onError: (e: unknown) => errors.push(e),
    };
    const client =
      typeof ClientOrFactory === 'function' && ClientOrFactory.prototype?.send
        ? new (ClientOrFactory as new (o: Record<string, unknown>) => {
            connect?: () => void;
            send: (m: Record<string, unknown>) => void;
            close: () => void;
          })(opts)
        : (ClientOrFactory as (o: Record<string, unknown>) => {
            connect?: () => void;
            send: (m: Record<string, unknown>) => void;
            close: () => void;
          })(opts);

    client.connect?.();
    const ws: MockWebSocket = e2eState.webSockets[0];
    ws.simulateOpen();

    // Malformed JSON frame must not crash
    expect(() => ws.simulateMessage('{bad-json')).not.toThrow();

    // Fatal room_full error + intentional close must not spawn infinite reconnect sockets
    ws.simulateMessage({ type: 'error', code: 'room_full', detail: 'Room is full' });
    const countAfterFatal = e2eState.webSockets.length;
    client.close();
    expect(() => client.send({ type: 'capture_request' })).not.toThrow();
    expect(e2eState.webSockets.length).toBe(countAfterFatal);
  });
});
