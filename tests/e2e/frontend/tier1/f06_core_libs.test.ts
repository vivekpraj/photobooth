import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CHUNK_HEADER_BYTES,
  MAX_CHUNK_BYTES,
  MAX_CHUNK_PAYLOAD_BYTES,
  MockWebSocket,
  PHOTOSTRIP_FORMATS,
  VISUAL_STYLINGS,
  WEBSITE_THEMES,
  e2eState,
  installE2EMocks,
  pickExport,
  resetE2EMocks,
  restoreE2EMocks,
} from '../../helpers/e2eMocks';

describe('Tier 1 — F6: Pure Core Libs (captureSync, chunkTransfer, designConfig, webview, websocket)', () => {
  beforeEach(() => {
    installE2EMocks();
    resetE2EMocks();
  });

  afterEach(() => {
    restoreE2EMocks();
  });

  it('captureSync computes RTT-median serverOffsetMs and remaining delay to capture_at', async () => {
    const mod = (await import('@/lib/captureSync')) as Record<string, unknown>;
    const computeOffset = pickExport<
      (
        samples: Array<{
          client_sent_at?: number;
          clientSentAt?: number;
          server_time?: number;
          serverTime?: number;
          client_received_at?: number;
          clientReceivedAt?: number;
          received_at?: number;
          receivedAt?: number;
        }>,
      ) => number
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

    const base = 1_700_000_000_000;
    const trueOffset = 2500;
    const rtts = [20, 24, 22, 26, 28];
    const samples = rtts.map((rtt, idx) => {
      const sent = base + idx * 1000;
      const recv = sent + rtt;
      const serverTime = sent + rtt / 2 + trueOffset;
      return {
        client_sent_at: sent,
        clientSentAt: sent,
        server_time: serverTime,
        serverTime,
        client_received_at: recv,
        clientReceivedAt: recv,
        received_at: recv,
        receivedAt: recv,
      };
    });

    const offset = computeOffset(samples);
    expect(Math.abs(offset - trueOffset)).toBeLessThanOrEqual(5);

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

    const localNow = base + 10_000;
    const captureAt = localNow + offset + 3500;
    const delay = calcDelay(captureAt, offset, localNow);
    expect(delay).toBeGreaterThanOrEqual(3495);
    expect(delay).toBeLessThanOrEqual(3505);
  });

  it('chunkTransfer splits a 40 KB JPEG payload into <=16384-byte DB chunks and reassembles byte-for-byte', async () => {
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
            complete?: boolean;
            done?: boolean;
            payload?: Uint8Array;
            data?: Uint8Array;
            captureNumber?: number;
          } | null;
        })
      | undefined;
    const reassembleFn = mod.reassembleChunks as
      | ((chunks: Array<Uint8Array | ArrayBuffer>) => {
          payload?: Uint8Array;
          data?: Uint8Array;
          captureNumber?: number;
        } | Uint8Array)
      | undefined;

    const payload = new Uint8Array(40 * 1024);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = (i * 13 + 7) & 0xff;
    }

    const chunks = chunkFn(payload, 2, 0);
    const expectedCount = Math.ceil(payload.length / MAX_CHUNK_PAYLOAD_BYTES);
    expect(chunks).toHaveLength(expectedCount); // 40960 / 16372 => 3 chunks

    chunks.forEach((rawChunk, idx) => {
      const chunk = rawChunk instanceof Uint8Array ? rawChunk : new Uint8Array(rawChunk);
      expect(chunk.byteLength).toBeGreaterThan(CHUNK_HEADER_BYTES);
      expect(chunk.byteLength).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
      // Verify 12-byte wire header: Magic 0x44 0x42 ("DB"), captureNumber, senderRole, chunkIndex u32 BE, totalChunks u32 BE
      expect(chunk[0]).toBe(0x44);
      expect(chunk[1]).toBe(0x42);
      expect(chunk[2]).toBe(2);
      expect(chunk[3]).toBe(0);
      const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      expect(view.getUint32(4, false)).toBe(idx);
      expect(view.getUint32(8, false)).toBe(expectedCount);
    });

    let reconstructed: Uint8Array | null = null;
    if (ReassemblerCtor) {
      const reassembler = new ReassemblerCtor();
      for (const chunk of chunks) {
        const res = reassembler.addChunk(chunk);
        if (res && (res.payload || res.data || res instanceof Uint8Array)) {
          reconstructed =
            res instanceof Uint8Array ? res : (res.payload ?? res.data ?? null);
        }
      }
    } else if (reassembleFn) {
      const res = reassembleFn(chunks);
      reconstructed = res instanceof Uint8Array ? res : (res.payload ?? res.data ?? null);
    } else {
      throw new Error(
        `Missing ChunkReassembler or reassembleChunks export in @/lib/chunkTransfer (${Object.keys(mod).join(', ')})`,
      );
    }

    expect(reconstructed).not.toBeNull();
    expect(reconstructed!.byteLength).toBe(payload.byteLength);
    expect(Buffer.from(reconstructed!).equals(Buffer.from(payload))).toBe(true);
  });

  it('designConfig resolves valid tokens for all 64 (4x4x4) combinations with strict layer independence', async () => {
    const mod = (await import('@/lib/designConfig')) as Record<string, unknown>;
    const resolveTokens = pickExport<
      (config: {
        website_theme: string;
        photostrip_format: string;
        visual_styling: string;
        caption?: string;
      }) => Record<string, unknown>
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

    const stripEchoKeys = (obj: Record<string, unknown>): Record<string, unknown> => {
      const copy: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (
          k === 'website_theme' ||
          k === 'photostrip_format' ||
          k === 'visual_styling' ||
          k === 'caption' ||
          k === 'config'
        ) {
          continue;
        }
        copy[k] = v;
      }
      return copy;
    };

    const serializedOutputs = new Set<string>();
    const strippedOutputs = new Set<string>();
    let count = 0;

    for (const website_theme of WEBSITE_THEMES) {
      for (const photostrip_format of PHOTOSTRIP_FORMATS) {
        for (const visual_styling of VISUAL_STYLINGS) {
          const resolved = resolveTokens({
            website_theme,
            photostrip_format,
            visual_styling,
            caption: 'DualBooth Test',
          });
          expect(resolved).toBeTruthy();
          expect(typeof resolved).toBe('object');
          expect(Object.keys(resolved).length).toBeGreaterThan(0);

          const serialized = JSON.stringify(resolved);
          expect(serialized.length).toBeGreaterThan(10);
          serializedOutputs.add(serialized);

          const stripped = stripEchoKeys(resolved);
          expect(Object.keys(stripped).length).toBeGreaterThan(0);
          strippedOutputs.add(JSON.stringify(stripped));
          count += 1;
        }
      }
    }

    expect(count).toBe(64);
    expect(serializedOutputs.size).toBe(64);
    expect(strippedOutputs.size).toBe(64);

    // Strict layer independence verification: varying 1 layer leaves the other 2 layers unchanged
    const baseline = resolveTokens({
      website_theme: WEBSITE_THEMES[0],
      photostrip_format: PHOTOSTRIP_FORMATS[0],
      visual_styling: VISUAL_STYLINGS[0],
      caption: 'DualBooth Test',
    });

    const findLayerKey = (obj: Record<string, unknown>, candidates: string[]): string | null =>
      candidates.find((k) => obj[k] !== null && typeof obj[k] === 'object') ?? null;

    const themeKey = findLayerKey(baseline, [
      'theme',
      'websiteTheme',
      'themeTokens',
      'website_theme_tokens',
    ]);
    const formatKey = findLayerKey(baseline, [
      'format',
      'photostripFormat',
      'formatTokens',
      'photostrip_format_tokens',
    ]);
    const stylingKey = findLayerKey(baseline, [
      'styling',
      'style',
      'visualStyling',
      'stylingTokens',
      'styleTokens',
      'visual_styling_tokens',
    ]);

    if (themeKey && formatKey && stylingKey) {
      const themeVariants = new Set<string>();
      for (const website_theme of WEBSITE_THEMES) {
        const res = resolveTokens({
          website_theme,
          photostrip_format: PHOTOSTRIP_FORMATS[0],
          visual_styling: VISUAL_STYLINGS[0],
          caption: 'DualBooth Test',
        });
        themeVariants.add(JSON.stringify(res[themeKey]));
        expect(res[formatKey]).toEqual(baseline[formatKey]);
        expect(res[stylingKey]).toEqual(baseline[stylingKey]);
      }
      expect(themeVariants.size).toBe(4);

      const formatVariants = new Set<string>();
      for (const photostrip_format of PHOTOSTRIP_FORMATS) {
        const res = resolveTokens({
          website_theme: WEBSITE_THEMES[0],
          photostrip_format,
          visual_styling: VISUAL_STYLINGS[0],
          caption: 'DualBooth Test',
        });
        formatVariants.add(JSON.stringify(res[formatKey]));
        expect(res[themeKey]).toEqual(baseline[themeKey]);
        expect(res[stylingKey]).toEqual(baseline[stylingKey]);
      }
      expect(formatVariants.size).toBe(4);

      const stylingVariants = new Set<string>();
      for (const visual_styling of VISUAL_STYLINGS) {
        const res = resolveTokens({
          website_theme: WEBSITE_THEMES[0],
          photostrip_format: PHOTOSTRIP_FORMATS[0],
          visual_styling,
          caption: 'DualBooth Test',
        });
        stylingVariants.add(JSON.stringify(res[stylingKey]));
        expect(res[themeKey]).toEqual(baseline[themeKey]);
        expect(res[formatKey]).toEqual(baseline[formatKey]);
      }
      expect(stylingVariants.size).toBe(4);
    } else {
      const baseStripped = stripEchoKeys(baseline);
      const changedKeysFor = (
        configs: Array<{ website_theme: string; photostrip_format: string; visual_styling: string }>,
      ): Set<string> => {
        const changed = new Set<string>();
        const variantSnapshots = new Set<string>();
        for (const cfg of configs) {
          const cur = stripEchoKeys(resolveTokens({ ...cfg, caption: 'DualBooth Test' }));
          variantSnapshots.add(JSON.stringify(cur));
          for (const key of new Set([...Object.keys(baseStripped), ...Object.keys(cur)])) {
            if (JSON.stringify(cur[key]) !== JSON.stringify(baseStripped[key])) {
              changed.add(key);
            }
          }
        }
        expect(variantSnapshots.size).toBe(4);
        expect(changed.size).toBeGreaterThan(0);
        return changed;
      };

      const themeKeys = changedKeysFor(
        WEBSITE_THEMES.map((website_theme) => ({
          website_theme,
          photostrip_format: PHOTOSTRIP_FORMATS[0],
          visual_styling: VISUAL_STYLINGS[0],
        })),
      );
      const formatKeys = changedKeysFor(
        PHOTOSTRIP_FORMATS.map((photostrip_format) => ({
          website_theme: WEBSITE_THEMES[0],
          photostrip_format,
          visual_styling: VISUAL_STYLINGS[0],
        })),
      );
      const stylingKeys = changedKeysFor(
        VISUAL_STYLINGS.map((visual_styling) => ({
          website_theme: WEBSITE_THEMES[0],
          photostrip_format: PHOTOSTRIP_FORMATS[0],
          visual_styling,
        })),
      );

      for (const k of themeKeys) {
        expect(formatKeys.has(k)).toBe(false);
        expect(stylingKeys.has(k)).toBe(false);
      }
      for (const k of formatKeys) {
        expect(stylingKeys.has(k)).toBe(false);
      }
    }
  });

  it('webview detects Instagram, TikTok, and Snapchat UAs while allowing native Safari/Chrome/Firefox', async () => {
    const mod = (await import('@/lib/webview')) as Record<string, unknown>;
    const detectWebView = pickExport<
      (ua?: string) => boolean | { isInAppWebView?: boolean; isWebView?: boolean; appName?: string | null }
    >(
      mod,
      ['isInAppWebView', 'detectInAppWebView', 'detectWebView', 'checkInAppBrowser'],
      '@/lib/webview',
    );

    const isBlocked = (ua: string): boolean => {
      const res = detectWebView(ua);
      if (typeof res === 'boolean') return res;
      return Boolean(res?.isInAppWebView ?? res?.isWebView);
    };

    const inAppAgents = [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Instagram 324.0.0.21.97',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36 BytedanceWebview/d8a21c6',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 TikTok 33.1.0',
      'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 musical_ly_31.2.4',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C66 Snapchat/12.80.0.35',
    ];
    for (const ua of inAppAgents) {
      expect(isBlocked(ua), `Expected WebView UA to be detected: ${ua}`).toBe(true);
    }

    const nativeAgents = [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0',
    ];
    for (const ua of nativeAgents) {
      expect(isBlocked(ua), `Expected native browser UA NOT to be flagged: ${ua}`).toBe(false);
    }
  });

  it('websocket client connects to WS /ws/{roomId}, sends typed events, and dispatches incoming events', async () => {
    const mod = (await import('@/lib/websocket')) as Record<string, unknown>;
    const ClientOrFactory = pickExport<
      | (new (opts: Record<string, unknown>) => {
          connect?: () => void;
          send: (msg: Record<string, unknown>) => void;
          on?: (type: string, cb: (ev: Record<string, unknown>) => void) => void;
          close: () => void;
        })
      | ((opts: Record<string, unknown>) => {
          connect?: () => void;
          send: (msg: Record<string, unknown>) => void;
          on?: (type: string, cb: (ev: Record<string, unknown>) => void) => void;
          close: () => void;
        })
    >(
      mod,
      ['BoothWebSocketClient', 'DualBoothWebSocket', 'WebSocketClient', 'createBoothWebSocket'],
      '@/lib/websocket',
    );

    const received: Array<Record<string, unknown>> = [];
    const opts = {
      roomId: 'ABX729',
      role: 'host',
      sessionId: 'sess-host-1',
      url: 'ws://localhost:8000/ws/ABX729?role=host&session_id=sess-host-1',
      onMessage: (ev: Record<string, unknown>) => received.push(ev),
    };

    const client =
      typeof ClientOrFactory === 'function' && ClientOrFactory.prototype?.send
        ? new (ClientOrFactory as new (o: Record<string, unknown>) => {
            connect?: () => void;
            send: (m: Record<string, unknown>) => void;
            on?: (t: string, cb: (e: Record<string, unknown>) => void) => void;
            close: () => void;
          })(opts)
        : (ClientOrFactory as (o: Record<string, unknown>) => {
            connect?: () => void;
            send: (m: Record<string, unknown>) => void;
            on?: (t: string, cb: (e: Record<string, unknown>) => void) => void;
            close: () => void;
          })(opts);

    client.connect?.();
    expect(e2eState.webSockets.length).toBeGreaterThanOrEqual(1);
    const ws: MockWebSocket = e2eState.webSockets[0];
    expect(ws.url).toContain('/ws/ABX729');

    client.on?.('capture_scheduled', (ev) => received.push(ev));
    ws.simulateOpen();

    client.send({ type: 'capture_request', capture_number: 1 });
    expect(ws.parsedSentMessages()).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'capture_request' })]),
    );

    ws.simulateMessage({
      type: 'capture_scheduled',
      capture_number: 1,
      capture_at: Date.now() + 3500,
    });
    expect(received).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'capture_scheduled', capture_number: 1 }),
      ]),
    );

    client.close();
  });
});
