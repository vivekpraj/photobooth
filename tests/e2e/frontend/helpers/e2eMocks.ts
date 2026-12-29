import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';

// Required by React 19 when calling act() in jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

export const FRONTEND_ROOT = 'd:\\Photobooth\\frontend';
export const FR_6_1_PRIVACY_NOTICE =
  'Photos are sent directly to your partner in this room and are never stored on our servers.';
export const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302';
export const DATA_CHANNEL_LABEL = 'photobooth-frames';
export const MAX_CHUNK_BYTES = 16384;
export const CHUNK_HEADER_BYTES = 12;
export const MAX_CHUNK_PAYLOAD_BYTES = MAX_CHUNK_BYTES - CHUNK_HEADER_BYTES; // 16372

export type WebsiteTheme = 'darkroom' | 'retro' | 'y2k' | 'minimal';
export type PhotostripFormat = 'classic' | 'polaroid' | 'film_negative' | 'contact_sheet';
export type VisualStyling =
  | 'subtle_elegant'
  | 'rich_expressive'
  | 'playful_animated'
  | 'analog_nostalgic';

export interface DesignConfig {
  website_theme: WebsiteTheme;
  photostrip_format: PhotostripFormat;
  visual_styling: VisualStyling;
  caption?: string;
}

export const WEBSITE_THEMES: WebsiteTheme[] = ['darkroom', 'retro', 'y2k', 'minimal'];
export const PHOTOSTRIP_FORMATS: PhotostripFormat[] = [
  'classic',
  'polaroid',
  'film_negative',
  'contact_sheet',
];
export const VISUAL_STYLINGS: VisualStyling[] = [
  'subtle_elegant',
  'rich_expressive',
  'playful_animated',
  'analog_nostalgic',
];

export const FORMAT_DIMENSIONS: Record<PhotostripFormat, { width: number; height: number }> = {
  classic: { width: 1200, height: 2700 },
  polaroid: { width: 1600, height: 2400 },
  film_negative: { width: 1400, height: 2700 },
  contact_sheet: { width: 1800, height: 2400 },
};

export interface CanvasCallRecord {
  method: string;
  args: unknown[];
}

export interface ToBlobCallRecord {
  type: string;
  quality: number | undefined;
  width: number;
  height: number;
}

export interface FetchCallRecord {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface DownloadClickRecord {
  href: string;
  download: string;
}

export interface NextNavigationMockState {
  pathname: string;
  params: Record<string, string>;
  search: string;
  pushCalls: string[];
  replaceCalls: string[];
  backCalls: number;
  refreshCalls: number;
}

type FetchRouteHandler = (
  url: string,
  init?: RequestInit,
) => Promise<Response> | Response;

interface ImageDimensionRule {
  match: string | RegExp;
  width: number;
  height: number;
  fail?: boolean;
}

interface GlobalE2EState {
  installed: boolean;
  next: NextNavigationMockState;
  canvases: Array<{
    canvas: HTMLCanvasElement;
    ctx: MockCanvasRenderingContext2D;
  }>;
  toBlobCalls: ToBlobCallRecord[];
  toDataURLCalls: ToBlobCallRecord[];
  createdUrls: string[];
  revokedUrls: string[];
  blobByUrl: Map<string, Blob>;
  urlCounter: number;
  imageRules: ImageDimensionRule[];
  defaultImageSize: { width: number; height: number };
  getUserMediaCalls: Array<MediaStreamConstraints | undefined>;
  getUserMediaError: Error | null;
  getUserMediaPendingResolver: ((stream: MediaStream) => void) | null;
  getUserMediaHoldPending: boolean;
  mediaDevicesAvailable: boolean;
  stoppedTracks: MockMediaStreamTrack[];
  peerConnections: MockRTCPeerConnection[];
  webSockets: MockWebSocket[];
  autoOpenWebSockets: boolean;
  fetchCalls: FetchCallRecord[];
  fetchHandler: FetchRouteHandler | null;
  fetchRoutes: Array<{
    method?: string;
    pattern: string | RegExp;
    status: number;
    body: unknown;
    headers?: Record<string, string>;
  }>;
  clipboardWrites: string[];
  downloadClicks: DownloadClickRecord[];
  userAgent: string;
  viewport: { width: number; height: number };
  mountedRoots: Array<{ root: Root; container: HTMLElement }>;
  originals: Record<string, unknown>;
}

const GLOBAL_STATE_KEY = '__DUALBOOTH_E2E_MOCK_STATE__';

function createInitialNextState(): NextNavigationMockState {
  return {
    pathname: '/',
    params: { roomId: 'ABX729' },
    search: '',
    pushCalls: [],
    replaceCalls: [],
    backCalls: 0,
    refreshCalls: 0,
  };
}

function getGlobalState(): GlobalE2EState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_STATE_KEY]) {
    const initial: GlobalE2EState = {
      installed: false,
      next: createInitialNextState(),
      canvases: [],
      toBlobCalls: [],
      toDataURLCalls: [],
      createdUrls: [],
      revokedUrls: [],
      blobByUrl: new Map(),
      urlCounter: 0,
      imageRules: [],
      defaultImageSize: { width: 1280, height: 720 },
      getUserMediaCalls: [],
      getUserMediaError: null,
      getUserMediaPendingResolver: null,
      getUserMediaHoldPending: false,
      mediaDevicesAvailable: true,
      stoppedTracks: [],
      peerConnections: [],
      webSockets: [],
      autoOpenWebSockets: false,
      fetchCalls: [],
      fetchHandler: null,
      fetchRoutes: [],
      clipboardWrites: [],
      downloadClicks: [],
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      mountedRoots: [],
      originals: {},
    };
    g[GLOBAL_STATE_KEY] = initial;
  }
  return g[GLOBAL_STATE_KEY] as GlobalE2EState;
}

export const e2eState = getGlobalState();

// Register Next.js App Router boundary mocks cleanly (never mocking DualBooth code)
vi.mock('next/navigation', () => {
  return {
    useRouter: () => ({
      push: (href: string) => {
        const st = getGlobalState();
        st.next.pushCalls.push(href);
        st.next.pathname = href.split('?')[0];
        const qIdx = href.indexOf('?');
        st.next.search = qIdx >= 0 ? href.slice(qIdx + 1) : '';
      },
      replace: (href: string) => {
        const st = getGlobalState();
        st.next.replaceCalls.push(href);
        st.next.pathname = href.split('?')[0];
        const qIdx = href.indexOf('?');
        st.next.search = qIdx >= 0 ? href.slice(qIdx + 1) : '';
      },
      back: () => {
        getGlobalState().next.backCalls += 1;
      },
      forward: () => {},
      refresh: () => {
        getGlobalState().next.refreshCalls += 1;
      },
      prefetch: async () => {},
    }),
    usePathname: () => getGlobalState().next.pathname,
    useParams: () => getGlobalState().next.params,
    useSearchParams: () => new URLSearchParams(getGlobalState().next.search),
    redirect: (href: string) => {
      throw new Error(`NEXT_REDIRECT:${href}`);
    },
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  };
});

vi.mock('next/link', () => {
  const LinkMock = React.forwardRef<
    HTMLAnchorElement,
    React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string | { pathname?: string } }
  >(function MockNextLink({ href, children, onClick, ...rest }, ref) {
    const resolvedHref = typeof href === 'string' ? href : href?.pathname ?? '/';
    return React.createElement(
      'a',
      {
        ...rest,
        ref,
        href: resolvedHref,
        onClick: (ev: React.MouseEvent<HTMLAnchorElement>) => {
          onClick?.(ev);
          if (!ev.defaultPrevented) {
            const st = getGlobalState();
            st.next.pushCalls.push(resolvedHref);
          }
        },
      },
      children,
    );
  });
  return { default: LinkMock };
});

vi.mock('next/image', () => {
  return {
    default: function MockNextImage(props: Record<string, unknown>) {
      const { src, alt, ...rest } = props;
      const safeRest = { ...rest };
      delete safeRest.fill;
      delete safeRest.priority;
      delete safeRest.unoptimized;
      return React.createElement('img', {
        ...safeRest,
        src: typeof src === 'string' ? src : '',
        alt: typeof alt === 'string' ? alt : '',
      });
    },
  };
});

vi.mock('next/font/google', () => {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return () => ({
          className: `mock-font-${String(prop)}`,
          style: { fontFamily: `${String(prop)}, sans-serif` },
          variable: `--font-${String(prop).toLowerCase()}`,
        });
      },
    },
  );
});

export class MockCanvasRenderingContext2D {
  canvas: HTMLCanvasElement;
  calls: CanvasCallRecord[] = [];
  drawImageCalls: unknown[][] = [];
  fillTextCalls: unknown[][] = [];
  fillRectCalls: unknown[][] = [];
  strokeRectCalls: unknown[][] = [];
  clearRectCalls: unknown[][] = [];
  translateCalls: unknown[][] = [];
  scaleCalls: unknown[][] = [];
  arcCalls: unknown[][] = [];
  filterHistory: string[] = [];
  fillStyleHistory: string[] = [];
  strokeStyleHistory: string[] = [];
  shadowBlurHistory: number[] = [];
  globalAlphaHistory: number[] = [];
  fontHistory: string[] = [];
  drawImageStyleSnapshots: Array<{
    dx: number;
    dy: number;
    dw: number;
    dh: number;
    filter: string;
    globalAlpha: number;
  }> = [];

  fillStyle: string | CanvasGradient | CanvasPattern = '#000000';
  strokeStyle: string | CanvasGradient | CanvasPattern = '#000000';
  font = '16px sans-serif';
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  shadowBlur = 0;
  shadowColor = 'rgba(0, 0, 0, 0)';
  shadowOffsetX = 0;
  shadowOffsetY = 0;
  imageSmoothingEnabled = true;
  imageSmoothingQuality: ImageSmoothingQuality = 'high';
  private _filter = 'none';
  private _stateStack: Array<Record<string, unknown>> = [];
  private _lastImageData: ImageData | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  get filter(): string {
    return this._filter;
  }

  set filter(val: string) {
    this._filter = val;
    this.filterHistory.push(val);
    this.calls.push({ method: 'set:filter', args: [val] });
  }

  private describeStyle(style: string | CanvasGradient | CanvasPattern): string {
    if (typeof style === 'string') return style;
    const maybeGrad = style as unknown as { __stops?: Array<[number, string]> };
    if (maybeGrad && Array.isArray(maybeGrad.__stops)) {
      return `gradient:${JSON.stringify(maybeGrad.__stops)}`;
    }
    return 'pattern';
  }

  private recordStyleState(): void {
    this.fillStyleHistory.push(this.describeStyle(this.fillStyle));
    this.strokeStyleHistory.push(this.describeStyle(this.strokeStyle));
    this.shadowBlurHistory.push(this.shadowBlur);
    this.globalAlphaHistory.push(this.globalAlpha);
    this.fontHistory.push(this.font);
  }

  private record(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  save(): void {
    this._stateStack.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      globalAlpha: this.globalAlpha,
      globalCompositeOperation: this.globalCompositeOperation,
      filter: this._filter,
      lineWidth: this.lineWidth,
      shadowBlur: this.shadowBlur,
      shadowColor: this.shadowColor,
      shadowOffsetX: this.shadowOffsetX,
      shadowOffsetY: this.shadowOffsetY,
    });
    this.record('save', []);
  }

  restore(): void {
    const prev = this._stateStack.pop();
    if (prev) {
      this.fillStyle = prev.fillStyle as string;
      this.strokeStyle = prev.strokeStyle as string;
      this.font = prev.font as string;
      this.textAlign = prev.textAlign as CanvasTextAlign;
      this.textBaseline = prev.textBaseline as CanvasTextBaseline;
      this.globalAlpha = prev.globalAlpha as number;
      this.globalCompositeOperation = prev.globalCompositeOperation as GlobalCompositeOperation;
      this._filter = prev.filter as string;
      this.lineWidth = prev.lineWidth as number;
      this.shadowBlur = prev.shadowBlur as number;
      this.shadowColor = prev.shadowColor as string;
      this.shadowOffsetX = prev.shadowOffsetX as number;
      this.shadowOffsetY = prev.shadowOffsetY as number;
    }
    this.record('restore', []);
  }

  translate(x: number, y: number): void {
    this.translateCalls.push([x, y]);
    this.record('translate', [x, y]);
  }

  scale(x: number, y: number): void {
    this.scaleCalls.push([x, y]);
    this.record('scale', [x, y]);
  }

  rotate(angle: number): void {
    this.record('rotate', [angle]);
  }

  setTransform(...args: unknown[]): void {
    this.record('setTransform', args);
  }

  resetTransform(): void {
    this.record('resetTransform', []);
  }

  drawImage(...args: unknown[]): void {
    this.recordStyleState();
    const dx = args.length >= 9 ? Number(args[5]) : Number(args[1] ?? 0);
    const dy = args.length >= 9 ? Number(args[6]) : Number(args[2] ?? 0);
    const dw = args.length >= 9 ? Number(args[7]) : Number(args[3] ?? 0);
    const dh = args.length >= 9 ? Number(args[8]) : Number(args[4] ?? 0);
    this.drawImageStyleSnapshots.push({
      dx,
      dy,
      dw,
      dh,
      filter: this._filter,
      globalAlpha: this.globalAlpha,
    });
    this.drawImageCalls.push(args);
    this.record('drawImage', args);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.recordStyleState();
    this.fillRectCalls.push([x, y, w, h, this.describeStyle(this.fillStyle)]);
    this.record('fillRect', [x, y, w, h]);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    this.recordStyleState();
    this.strokeRectCalls.push([x, y, w, h, this.describeStyle(this.strokeStyle)]);
    this.record('strokeRect', [x, y, w, h]);
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.clearRectCalls.push([x, y, w, h]);
    this.record('clearRect', [x, y, w, h]);
  }

  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    this.recordStyleState();
    this.fillTextCalls.push([text, x, y, maxWidth]);
    this.record('fillText', maxWidth !== undefined ? [text, x, y, maxWidth] : [text, x, y]);
  }

  strokeText(text: string, x: number, y: number, maxWidth?: number): void {
    this.recordStyleState();
    this.record('strokeText', maxWidth !== undefined ? [text, x, y, maxWidth] : [text, x, y]);
  }

  measureText(text: string): TextMetrics {
    const width = String(text).length * 8;
    return {
      width,
      actualBoundingBoxAscent: 12,
      actualBoundingBoxDescent: 4,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: width,
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 4,
      emHeightAscent: 12,
      emHeightDescent: 4,
      hangingBaseline: 10,
      alphabeticBaseline: 0,
      ideographicBaseline: -2,
    } as TextMetrics;
  }

  beginPath(): void {
    this.record('beginPath', []);
  }

  closePath(): void {
    this.record('closePath', []);
  }

  moveTo(x: number, y: number): void {
    this.record('moveTo', [x, y]);
  }

  lineTo(x: number, y: number): void {
    this.record('lineTo', [x, y]);
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.record('quadraticCurveTo', [cpx, cpy, x, y]);
  }

  bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number,
  ): void {
    this.record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
  }

  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void {
    this.recordStyleState();
    this.arcCalls.push([x, y, radius, startAngle, endAngle, counterclockwise]);
    this.record('arc', [x, y, radius, startAngle, endAngle, counterclockwise]);
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.record('rect', [x, y, w, h]);
  }

  roundRect(x: number, y: number, w: number, h: number, radii?: number | number[]): void {
    this.record('roundRect', [x, y, w, h, radii]);
  }

  clip(): void {
    this.record('clip', []);
  }

  fill(): void {
    this.recordStyleState();
    this.record('fill', []);
  }

  stroke(): void {
    this.recordStyleState();
    this.record('stroke', []);
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    this.record('createLinearGradient', [x0, y0, x1, y1]);
    const stops: Array<[number, string]> = [];
    return {
      __stops: stops,
      addColorStop: (offset: number, color: string) => {
        stops.push([offset, color]);
      },
    } as unknown as CanvasGradient;
  }

  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): CanvasGradient {
    this.record('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
    const stops: Array<[number, string]> = [];
    return {
      __stops: stops,
      addColorStop: (offset: number, color: string) => {
        stops.push([offset, color]);
      },
    } as unknown as CanvasGradient;
  }

  createPattern(): CanvasPattern | null {
    return {} as CanvasPattern;
  }

  createImageData(sw: number, sh: number): ImageData {
    const w = Math.max(1, Math.floor(sw));
    const h = Math.max(1, Math.floor(sh));
    return {
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
      colorSpace: 'srgb',
    };
  }

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    this.record('getImageData', [sx, sy, sw, sh]);
    const w = Math.max(1, Math.floor(sw));
    const h = Math.max(1, Math.floor(sh));
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 120;
      data[i + 1] = 110;
      data[i + 2] = 100;
      data[i + 3] = 255;
    }
    return { width: w, height: h, data, colorSpace: 'srgb' };
  }

  putImageData(imageData: ImageData, dx: number, dy: number): void {
    this._lastImageData = imageData;
    this.record('putImageData', [imageData.width, imageData.height, dx, dy]);
  }
}

export class MockMediaStreamTrack {
  id: string;
  kind: 'video' | 'audio';
  label: string;
  enabled = true;
  muted = false;
  readyState: 'live' | 'ended' = 'live';
  private settings: MediaTrackSettings;

  constructor(kind: 'video' | 'audio' = 'video', settings: MediaTrackSettings = {}) {
    this.id = `mock-track-${Math.random().toString(36).slice(2, 8)}`;
    this.kind = kind;
    this.label = kind === 'video' ? 'Mock Front Camera' : 'Mock Audio';
    this.settings = {
      width: 1280,
      height: 720,
      facingMode: 'user',
      ...settings,
    };
  }

  stop(): void {
    if (this.readyState !== 'ended') {
      this.readyState = 'ended';
      e2eState.stoppedTracks.push(this);
    }
  }

  getSettings(): MediaTrackSettings {
    return { ...this.settings };
  }

  clone(): MockMediaStreamTrack {
    return new MockMediaStreamTrack(this.kind, this.settings);
  }
}

export class MockMediaStream {
  id: string;
  private tracks: MockMediaStreamTrack[];

  constructor(tracks: MockMediaStreamTrack[] = [new MockMediaStreamTrack('video')]) {
    this.id = `mock-stream-${Math.random().toString(36).slice(2, 8)}`;
    this.tracks = [...tracks];
  }

  get active(): boolean {
    return this.tracks.some((t) => t.readyState === 'live');
  }

  getTracks(): MockMediaStreamTrack[] {
    return [...this.tracks];
  }

  getVideoTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'video');
  }

  getAudioTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  addTrack(track: MockMediaStreamTrack): void {
    this.tracks.push(track);
  }

  removeTrack(track: MockMediaStreamTrack): void {
    this.tracks = this.tracks.filter((t) => t !== track);
  }
}

export class MockRTCDataChannel {
  label: string;
  ordered: boolean;
  maxRetransmits: number | null;
  binaryType: BinaryType = 'arraybuffer';
  readyState: RTCDataChannelState = 'connecting';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;

  onopen: ((ev: Event) => void) | null = null;
  onclose: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onbufferedamountlow: ((ev: Event) => void) | null = null;

  sentPayloads: Array<string | ArrayBuffer | Uint8Array> = [];
  private listeners = new Map<string, Set<EventListener>>();
  private peerChannel: MockRTCDataChannel | null = null;

  constructor(label: string, init?: RTCDataChannelInit) {
    this.label = label;
    this.ordered = init?.ordered ?? true;
    this.maxRetransmits = init?.maxRetransmits ?? null;
  }

  addEventListener(type: string, listener: EventListener): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, ev: Event): void {
    const prop = (this as unknown as Record<string, unknown>)[`on${type}`];
    if (typeof prop === 'function') {
      (prop as (e: Event) => void).call(this, ev);
    }
    this.listeners.get(type)?.forEach((fn) => fn.call(this, ev));
  }

  linkPeer(other: MockRTCDataChannel): void {
    this.peerChannel = other;
    other.peerChannel = this;
  }

  simulateOpen(): void {
    this.readyState = 'open';
    this.emit('open', new Event('open'));
  }

  simulateMessage(data: string | ArrayBuffer | Uint8Array): void {
    let payload: unknown = data;
    if (data instanceof Uint8Array) {
      payload = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    this.emit('message', new MessageEvent('message', { data: payload }));
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.readyState !== 'open') {
      throw new DOMException(
        `RTCDataChannel.readyState is '${this.readyState}', not 'open'`,
        'InvalidStateError',
      );
    }
    let stored: string | ArrayBuffer;
    if (typeof data === 'string') {
      stored = data;
    } else if (data instanceof ArrayBuffer) {
      stored = data.slice(0);
    } else {
      stored = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    this.sentPayloads.push(stored);
    if (this.peerChannel && this.peerChannel.readyState === 'open') {
      const target = this.peerChannel;
      queueMicrotask(() => {
        target.simulateMessage(stored);
      });
    }
  }

  close(): void {
    if (this.readyState !== 'closed') {
      this.readyState = 'closed';
      this.emit('close', new Event('close'));
    }
  }
}

export class MockRTCPeerConnection {
  configuration: RTCConfiguration;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';

  onicecandidate: ((ev: RTCPeerConnectionIceEvent) => void) | null = null;
  ontrack: ((ev: RTCTrackEvent) => void) | null = null;
  ondatachannel: ((ev: RTCDataChannelEvent) => void) | null = null;
  oniceconnectionstatechange: ((ev: Event) => void) | null = null;
  onconnectionstatechange: ((ev: Event) => void) | null = null;
  onsignalingstatechange: ((ev: Event) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  addedTracks: Array<{ track: MediaStreamTrack; streams: MediaStream[] }> = [];
  addedIceCandidates: RTCIceCandidateInit[] = [];
  closed = false;

  private listeners = new Map<string, Set<EventListener>>();
  private peer: MockRTCPeerConnection | null = null;
  private offerCounter = 0;

  constructor(configuration: RTCConfiguration = {}) {
    this.configuration = configuration;
    e2eState.peerConnections.push(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, ev: Event): void {
    const prop = (this as unknown as Record<string, unknown>)[`on${type}`];
    if (typeof prop === 'function') {
      (prop as (e: Event) => void).call(this, ev);
    }
    this.listeners.get(type)?.forEach((fn) => fn.call(this, ev));
  }

  linkPeer(other: MockRTCPeerConnection): void {
    this.peer = other;
    other.peer = this;
  }

  createDataChannel(label: string, init?: RTCDataChannelInit): MockRTCDataChannel {
    const ch = new MockRTCDataChannel(label, init);
    this.dataChannels.push(ch);
    return ch;
  }

  addTrack(track: MediaStreamTrack, ...streams: MediaStream[]): RTCRtpSender {
    this.addedTracks.push({ track, streams });
    return { track } as unknown as RTCRtpSender;
  }

  getSenders(): RTCRtpSender[] {
    return this.addedTracks.map((t) => ({ track: t.track }) as unknown as RTCRtpSender);
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.offerCounter += 1;
    return {
      type: 'offer',
      sdp: `v=0\r\no=- ${this.offerCounter} 2 IN IP4 127.0.0.1\r\ns=DualBoothOffer\r\n`,
    };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.offerCounter += 1;
    return {
      type: 'answer',
      sdp: `v=0\r\no=- ${this.offerCounter} 2 IN IP4 127.0.0.1\r\ns=DualBoothAnswer\r\n`,
    };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
    this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    this.emit('signalingstatechange', new Event('signalingstatechange'));
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
    this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    this.emit('signalingstatechange', new Event('signalingstatechange'));
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.remoteDescription) {
      throw new DOMException(
        'Cannot add ICE candidate before remoteDescription is set',
        'InvalidStateError',
      );
    }
    this.addedIceCandidates.push(candidate);
  }

  simulateIceCandidate(candidate: RTCIceCandidateInit): void {
    this.emit('icecandidate', { candidate } as unknown as RTCPeerConnectionIceEvent);
  }

  simulateRemoteTrack(
    stream: MediaStream = new MockMediaStream() as unknown as MediaStream,
  ): void {
    const track = stream.getTracks()[0];
    this.emit('track', { track, streams: [stream] } as unknown as RTCTrackEvent);
  }

  simulateIncomingDataChannel(channel: MockRTCDataChannel): void {
    this.dataChannels.push(channel);
    this.emit('datachannel', { channel } as unknown as RTCDataChannelEvent);
  }

  simulateConnectionState(
    iceState: RTCIceConnectionState,
    connState: RTCPeerConnectionState = iceState as RTCPeerConnectionState,
  ): void {
    this.iceConnectionState = iceState;
    this.connectionState = connState;
    this.emit('iceconnectionstatechange', new Event('iceconnectionstatechange'));
    this.emit('connectionstatechange', new Event('connectionstatechange'));
  }

  close(): void {
    this.closed = true;
    this.signalingState = 'closed';
    this.iceConnectionState = 'closed';
    this.connectionState = 'closed';
    for (const ch of this.dataChannels) {
      ch.close();
    }
  }
}

export class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  url: string;
  protocol = '';
  readyState: number = MockWebSocket.CONNECTING;
  binaryType: BinaryType = 'blob';

  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  sentMessages: string[] = [];
  closeCalls: Array<{ code?: number; reason?: string }> = [];
  private listeners = new Map<string, Set<EventListener>>();

  constructor(url: string | URL, protocols?: string | string[]) {
    this.url = String(url);
    if (typeof protocols === 'string') {
      this.protocol = protocols;
    }
    e2eState.webSockets.push(this);
    if (e2eState.autoOpenWebSockets) {
      queueMicrotask(() => {
        if (this.readyState === MockWebSocket.CONNECTING) {
          this.simulateOpen();
        }
      });
    }
  }

  addEventListener(type: string, listener: EventListener): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, ev: Event): void {
    const prop = (this as unknown as Record<string, unknown>)[`on${type}`];
    if (typeof prop === 'function') {
      (prop as (e: Event) => void).call(this, ev);
    }
    this.listeners.get(type)?.forEach((fn) => fn.call(this, ev));
  }

  parsedSentMessages<T = Record<string, unknown>>(): T[] {
    return this.sentMessages.map((raw) => JSON.parse(raw) as T);
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new DOMException(
        `WebSocket is not open (readyState=${this.readyState})`,
        'InvalidStateError',
      );
    }
    this.sentMessages.push(typeof data === 'string' ? data : String(data));
  }

  close(code = 1000, reason = ''): void {
    this.closeCalls.push({ code, reason });
    if (this.readyState === MockWebSocket.CLOSED) return;
    this.readyState = MockWebSocket.CLOSED;
    this.emit(
      'close',
      new CloseEvent('close', { code, reason, wasClean: code === 1000 }),
    );
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.emit('open', new Event('open'));
  }

  simulateMessage(payload: unknown): void {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    this.emit('message', new MessageEvent('message', { data }));
  }

  simulateClose(code = 1006, reason = '', wasClean = false): void {
    this.readyState = MockWebSocket.CLOSED;
    this.emit('close', new CloseEvent('close', { code, reason, wasClean }));
  }

  simulateError(): void {
    this.emit('error', new Event('error'));
  }
}

function createMockBlob(type: string, width: number, height: number, quality?: number): Blob {
  const mime = type || 'image/png';
  let header: number[];
  if (mime === 'image/jpeg') {
    header = [0xff, 0xd8, 0xff, 0xe0];
  } else {
    header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  }
  const meta = new TextEncoder().encode(
    JSON.stringify({ mime, width, height, quality: quality ?? null }),
  );
  const bytes = new Uint8Array(header.length + meta.length);
  bytes.set(header, 0);
  bytes.set(meta, header.length);
  return new Blob([bytes], { type: mime });
}

class MockImageElement {
  width = 0;
  height = 0;
  naturalWidth = 0;
  naturalHeight = 0;
  complete = false;
  crossOrigin: string | null = null;
  onload: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private _src = '';
  private listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, fn: EventListener): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: EventListener): void {
    this.listeners.get(type)?.delete(fn);
  }

  private emit(type: 'load' | 'error'): void {
    const ev = new Event(type);
    const handler = type === 'load' ? this.onload : this.onerror;
    if (typeof handler === 'function') {
      handler.call(this as unknown as GlobalEventHandlers, ev);
    }
    this.listeners.get(type)?.forEach((fn) => fn.call(this, ev));
  }

  get src(): string {
    return this._src;
  }

  set src(val: string) {
    this._src = val;
    this.complete = false;
    queueMicrotask(() => {
      if (!val || val === 'invalid://' || val.startsWith('blob:invalid')) {
        this.emit('error');
        return;
      }
      const blob = e2eState.blobByUrl.get(val);
      if (blob && (blob.size === 0 || blob.type === 'text/invalid')) {
        this.emit('error');
        return;
      }
      const matched = e2eState.imageRules.find((r) =>
        typeof r.match === 'string' ? val.includes(r.match) : r.match.test(val),
      );
      if (matched?.fail) {
        this.emit('error');
        return;
      }
      const w = matched?.width ?? e2eState.defaultImageSize.width;
      const h = matched?.height ?? e2eState.defaultImageSize.height;
      this.naturalWidth = w;
      this.naturalHeight = h;
      this.width = w;
      this.height = h;
      this.complete = true;
      this.emit('load');
    });
  }
}

function saveOriginalsOnce(): void {
  if (Object.keys(e2eState.originals).length > 0) return;
  const g = globalThis as Record<string, unknown>;
  e2eState.originals = {
    fetch: g.fetch,
    WebSocket: g.WebSocket,
    RTCPeerConnection: g.RTCPeerConnection,
    MediaStream: g.MediaStream,
    Image: g.Image,
    createImageBitmap: g.createImageBitmap,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
    getContext: HTMLCanvasElement.prototype.getContext,
    toBlob: HTMLCanvasElement.prototype.toBlob,
    toDataURL: HTMLCanvasElement.prototype.toDataURL,
    mediaPlay: HTMLMediaElement.prototype.play,
    mediaPause: HTMLMediaElement.prototype.pause,
    anchorClick: HTMLAnchorElement.prototype.click,
    userAgentDesc:
      typeof Navigator !== 'undefined'
        ? Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent')
        : undefined,
    mediaDevicesDesc:
      typeof Navigator !== 'undefined'
        ? Object.getOwnPropertyDescriptor(Navigator.prototype, 'mediaDevices')
        : undefined,
    clipboardDesc:
      typeof Navigator !== 'undefined'
        ? Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard')
        : undefined,
    navOwnUserAgentDesc: Object.getOwnPropertyDescriptor(navigator, 'userAgent'),
    navOwnMediaDevicesDesc: Object.getOwnPropertyDescriptor(navigator, 'mediaDevices'),
    navOwnClipboardDesc: Object.getOwnPropertyDescriptor(navigator, 'clipboard'),
    matchMedia: window.matchMedia,
    ResizeObserver: g.ResizeObserver,
    IntersectionObserver: g.IntersectionObserver,
  };
}

function createFetchMock(): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const isRequest = typeof Request !== 'undefined' && input instanceof Request;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? (isRequest ? input.method : undefined) ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          headers[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) headers[k] = v;
      } else {
        Object.assign(headers, init.headers);
      }
    } else if (isRequest) {
      input.headers.forEach((v, k) => {
        headers[k] = v;
      });
    }
    let parsedBody: unknown = init?.body ?? null;
    if (typeof init?.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    e2eState.fetchCalls.push({ url, method, headers, body: parsedBody });

    if (e2eState.fetchHandler) {
      return await e2eState.fetchHandler(url, init);
    }

    for (let i = e2eState.fetchRoutes.length - 1; i >= 0; i -= 1) {
      const route = e2eState.fetchRoutes[i];
      if (route.method && route.method.toUpperCase() !== method) continue;
      const matches =
        typeof route.pattern === 'string'
          ? url.includes(route.pattern)
          : route.pattern.test(url);
      if (matches) {
        return new Response(
          typeof route.body === 'string' ? route.body : JSON.stringify(route.body),
          {
            status: route.status,
            headers: {
              'Content-Type': 'application/json',
              ...(route.headers ?? {}),
            },
          },
        );
      }
    }

    return new Response(JSON.stringify({ detail: `unmocked_route:${method} ${url}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

export function installE2EMocks(): void {
  saveOriginalsOnce();
  const g = globalThis as Record<string, unknown>;

  // Canvas 2D + Export
  const ctxMap = new WeakMap<HTMLCanvasElement, MockCanvasRenderingContext2D>();
  HTMLCanvasElement.prototype.getContext = function (
    contextId: string,
  ): RenderingContext | null {
    if (contextId !== '2d') return null;
    let ctx = ctxMap.get(this);
    if (!ctx) {
      ctx = new MockCanvasRenderingContext2D(this);
      ctxMap.set(this, ctx);
      e2eState.canvases.push({ canvas: this, ctx });
    }
    return ctx as unknown as CanvasRenderingContext2D;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;

  HTMLCanvasElement.prototype.toBlob = function (
    callback: BlobCallback,
    type = 'image/png',
    quality?: number,
  ): void {
    e2eState.toBlobCalls.push({
      type,
      quality,
      width: this.width,
      height: this.height,
    });
    queueMicrotask(() => {
      if (this.width <= 0 || this.height <= 0) {
        callback(null);
        return;
      }
      callback(createMockBlob(type, this.width, this.height, quality));
    });
  };

  HTMLCanvasElement.prototype.toDataURL = function (
    type = 'image/png',
    quality?: number,
  ): string {
    e2eState.toDataURLCalls.push({
      type,
      quality,
      width: this.width,
      height: this.height,
    });
    return `data:${type};base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=`;
  };

  // Object URLs
  URL.createObjectURL = (obj: Blob | MediaSource): string => {
    e2eState.urlCounter += 1;
    const url = `blob:dualbooth-e2e/${e2eState.urlCounter}`;
    e2eState.createdUrls.push(url);
    if (obj instanceof Blob) {
      e2eState.blobByUrl.set(url, obj);
    }
    return url;
  };
  URL.revokeObjectURL = (url: string): void => {
    e2eState.revokedUrls.push(url);
    e2eState.blobByUrl.delete(url);
  };

  // Image & Video
  g.Image = MockImageElement;
  window.Image = MockImageElement as unknown as typeof Image;
  g.createImageBitmap = async (source: unknown) => {
    if (source instanceof Blob && source.size === 0) {
      throw new Error('Cannot decode empty Blob');
    }
    return {
      width: e2eState.defaultImageSize.width,
      height: e2eState.defaultImageSize.height,
      close: () => {},
    };
  };

  HTMLMediaElement.prototype.play = async () => undefined;
  HTMLMediaElement.prototype.pause = () => undefined;

  if (!Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, '__e2ePatched')) {
    const srcObjectMap = new WeakMap<HTMLMediaElement, MediaProvider | null>();
    Object.defineProperty(HTMLVideoElement.prototype, '__e2ePatched', { value: true });
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
      configurable: true,
      get() {
        return srcObjectMap.get(this) ?? null;
      },
      set(val: MediaProvider | null) {
        srcObjectMap.set(this, val);
      },
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      configurable: true,
      get() {
        return srcObjectMap.get(this) ? 1280 : 0;
      },
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
      configurable: true,
      get() {
        return srcObjectMap.get(this) ? 720 : 0;
      },
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'readyState', {
      configurable: true,
      get() {
        return srcObjectMap.get(this) ? 4 : 0;
      },
    });
  }

  // Navigator UA, MediaDevices, Clipboard
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    get: () => e2eState.userAgent,
  });

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    get: () => {
      if (!e2eState.mediaDevicesAvailable) return undefined;
      return {
        getUserMedia: (constraints?: MediaStreamConstraints) => {
          e2eState.getUserMediaCalls.push(constraints);
          if (e2eState.getUserMediaError) {
            return Promise.reject(e2eState.getUserMediaError);
          }
          if (e2eState.getUserMediaHoldPending) {
            return new Promise<MediaStream>((resolve) => {
              e2eState.getUserMediaPendingResolver = resolve;
            });
          }
          return Promise.resolve(new MockMediaStream() as unknown as MediaStream);
        },
        enumerateDevices: async () => [
          { deviceId: 'cam-front', kind: 'videoinput', label: 'Mock Front Camera', groupId: 'g1' },
        ],
      };
    },
  });

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        e2eState.clipboardWrites.push(text);
      },
      readText: async () => e2eState.clipboardWrites[e2eState.clipboardWrites.length - 1] ?? '',
    },
  });

  // Download click spy
  HTMLAnchorElement.prototype.click = function () {
    e2eState.downloadClicks.push({
      href: this.getAttribute('href') ?? this.href ?? '',
      download: this.getAttribute('download') ?? this.download ?? '',
    });
  };

  // Network & WebRTC
  g.MediaStream = MockMediaStream;
  g.RTCPeerConnection = MockRTCPeerConnection;
  g.WebSocket = MockWebSocket;
  g.fetch = createFetchMock();

  // Observers & matchMedia
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;

  g.ResizeObserver = class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  g.IntersectionObserver = class MockIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  e2eState.installed = true;
}

export async function cleanupRenderedRoots(): Promise<void> {
  const entries = e2eState.mountedRoots.splice(0, e2eState.mountedRoots.length);
  for (const { root, container } of entries) {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
}

export function resetE2EMocks(): void {
  e2eState.next = createInitialNextState();
  e2eState.canvases = [];
  e2eState.toBlobCalls = [];
  e2eState.toDataURLCalls = [];
  e2eState.createdUrls = [];
  e2eState.revokedUrls = [];
  e2eState.blobByUrl.clear();
  e2eState.urlCounter = 0;
  e2eState.imageRules = [];
  e2eState.defaultImageSize = { width: 1280, height: 720 };
  e2eState.getUserMediaCalls = [];
  e2eState.getUserMediaError = null;
  e2eState.getUserMediaPendingResolver = null;
  e2eState.getUserMediaHoldPending = false;
  e2eState.mediaDevicesAvailable = true;
  e2eState.stoppedTracks = [];
  e2eState.peerConnections = [];
  e2eState.webSockets = [];
  e2eState.autoOpenWebSockets = false;
  e2eState.fetchCalls = [];
  e2eState.fetchHandler = null;
  e2eState.fetchRoutes = [];
  e2eState.clipboardWrites = [];
  e2eState.downloadClicks = [];
  e2eState.userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  setViewportSize(1280, 800);
}

export function restoreE2EMocks(): void {
  if (!e2eState.installed) return;
  const g = globalThis as Record<string, unknown>;
  const orig = e2eState.originals;
  if (orig.fetch) g.fetch = orig.fetch;
  if (orig.WebSocket) g.WebSocket = orig.WebSocket;
  if (orig.RTCPeerConnection) g.RTCPeerConnection = orig.RTCPeerConnection;
  if (orig.MediaStream) g.MediaStream = orig.MediaStream;
  if (orig.Image) {
    g.Image = orig.Image;
    window.Image = orig.Image as typeof Image;
  }
  if (orig.createImageBitmap) g.createImageBitmap = orig.createImageBitmap;
  if (orig.createObjectURL) URL.createObjectURL = orig.createObjectURL as typeof URL.createObjectURL;
  if (orig.revokeObjectURL) URL.revokeObjectURL = orig.revokeObjectURL as typeof URL.revokeObjectURL;
  if (orig.getContext)
    HTMLCanvasElement.prototype.getContext =
      orig.getContext as typeof HTMLCanvasElement.prototype.getContext;
  if (orig.toBlob)
    HTMLCanvasElement.prototype.toBlob = orig.toBlob as typeof HTMLCanvasElement.prototype.toBlob;
  if (orig.toDataURL)
    HTMLCanvasElement.prototype.toDataURL =
      orig.toDataURL as typeof HTMLCanvasElement.prototype.toDataURL;
  if (orig.mediaPlay) HTMLMediaElement.prototype.play = orig.mediaPlay as typeof HTMLMediaElement.prototype.play;
  if (orig.mediaPause) HTMLMediaElement.prototype.pause = orig.mediaPause as typeof HTMLMediaElement.prototype.pause;
  if (orig.anchorClick)
    HTMLAnchorElement.prototype.click = orig.anchorClick as typeof HTMLAnchorElement.prototype.click;

  for (const [prop, protoDesc, ownDesc] of [
    ['userAgent', orig.userAgentDesc, orig.navOwnUserAgentDesc],
    ['mediaDevices', orig.mediaDevicesDesc, orig.navOwnMediaDevicesDesc],
    ['clipboard', orig.clipboardDesc, orig.navOwnClipboardDesc],
  ] as const) {
    try {
      Reflect.deleteProperty(navigator, prop);
    } catch {
      // ignore if non-configurable
    }
    if (protoDesc && typeof Navigator !== 'undefined') {
      Object.defineProperty(Navigator.prototype, prop, protoDesc as PropertyDescriptor);
    }
    if (ownDesc) {
      Object.defineProperty(navigator, prop, ownDesc as PropertyDescriptor);
    }
  }
  if (orig.matchMedia) window.matchMedia = orig.matchMedia as typeof window.matchMedia;
  if (orig.ResizeObserver) g.ResizeObserver = orig.ResizeObserver;
  if (orig.IntersectionObserver) g.IntersectionObserver = orig.IntersectionObserver;
  e2eState.installed = false;
}

// --- Configuration & Inspection Helpers ---

export function setMockUserAgent(ua: string): void {
  e2eState.userAgent = ua;
}

export function setMockNextNavigation(opts: {
  pathname?: string;
  params?: Record<string, string>;
  search?: string;
}): void {
  if (opts.pathname !== undefined) e2eState.next.pathname = opts.pathname;
  if (opts.params !== undefined) e2eState.next.params = { ...opts.params };
  if (opts.search !== undefined) e2eState.next.search = opts.search;
}

export function setViewportSize(width: number, height: number): void {
  e2eState.viewport = { width, height };
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  window.dispatchEvent(new Event('resize'));
}

export function setGetUserMediaError(name: string, message = 'Camera error'): void {
  const err = new DOMException(message, name);
  e2eState.getUserMediaError = err;
}

export function clearGetUserMediaError(): void {
  e2eState.getUserMediaError = null;
}

export function setMediaDevicesAvailable(available: boolean): void {
  e2eState.mediaDevicesAvailable = available;
}

export function holdGetUserMediaPending(): { resolveWith: (stream?: MediaStream) => void } {
  e2eState.getUserMediaHoldPending = true;
  return {
    resolveWith: (stream?: MediaStream) => {
      e2eState.getUserMediaHoldPending = false;
      const resolver = e2eState.getUserMediaPendingResolver;
      e2eState.getUserMediaPendingResolver = null;
      resolver?.(stream ?? (new MockMediaStream() as unknown as MediaStream));
    },
  };
}

export function mockFetchRoute(
  method: string | undefined,
  pattern: string | RegExp,
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): void {
  e2eState.fetchRoutes.push({ method, pattern, status, body, headers });
}

export function setFetchHandler(handler: FetchRouteHandler | null): void {
  e2eState.fetchHandler = handler;
}

export function setNextImageDimensions(match: string | RegExp, width: number, height: number): void {
  e2eState.imageRules.push({ match, width, height });
}

export function setDefaultImageDimensions(width: number, height: number): void {
  e2eState.defaultImageSize = { width, height };
}

export function markInvalidImagePattern(match: string | RegExp): void {
  e2eState.imageRules.push({ match, width: 0, height: 0, fail: true });
}

export function getActiveObjectUrls(): string[] {
  const revoked = new Set(e2eState.revokedUrls);
  return e2eState.createdUrls.filter((u) => !revoked.has(u));
}

export function createTestJpegBlob(sizeBytes = 1024, fillByte = 0xab): Blob {
  const data = new Uint8Array(Math.max(4, sizeBytes));
  data[0] = 0xff;
  data[1] = 0xd8;
  data[2] = 0xff;
  data[3] = 0xe0;
  for (let i = 4; i < data.length; i += 1) {
    data[i] = (fillByte + i) & 0xff;
  }
  return new Blob([data], { type: 'image/jpeg' });
}

export function createThreeSamplePairs(sizeBytes = 1024): Array<{ host: Blob; guest: Blob }> {
  return [1, 2, 3].map((idx) => ({
    host: createTestJpegBlob(sizeBytes, 0x10 + idx),
    guest: createTestJpegBlob(sizeBytes, 0x80 + idx),
  }));
}

// --- React 19 DOM Rendering & Interaction Helpers (zero @testing-library/react) ---

export interface RenderedView {
  container: HTMLElement;
  root: Root;
  rerender: (nextEl: React.ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
}

export async function renderReact(element: React.ReactElement): Promise<RenderedView> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  e2eState.mountedRoots.push({ root, container });

  await act(async () => {
    root.render(element);
  });

  return {
    container,
    root,
    rerender: async (nextEl: React.ReactElement) => {
      await act(async () => {
        root.render(nextEl);
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      const idx = e2eState.mountedRoots.findIndex((item) => item.root === root);
      if (idx >= 0) e2eState.mountedRoots.splice(idx, 1);
    },
  };
}

export async function renderPageComponent(
  PageComponent: unknown,
  props: Record<string, unknown> = {},
): Promise<RenderedView> {
  const fn = PageComponent as (p: Record<string, unknown>) => React.ReactElement | Promise<React.ReactElement>;
  if (fn.constructor?.name === 'AsyncFunction') {
    const resolvedEl = await fn(props);
    return renderReact(resolvedEl);
  }
  return renderReact(React.createElement(fn as React.ComponentType<Record<string, unknown>>, props));
}

export async function flushAsync(turns = 4): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

export async function clickElement(el: Element): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

export async function setInputValue(
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): Promise<void> {
  await act(async () => {
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : input instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

export function findElementsByText(container: ParentNode, pattern: string | RegExp): HTMLElement[] {
  const matches: HTMLElement[] = [];
  const all = Array.from(container.querySelectorAll('*')) as HTMLElement[];
  for (const el of all) {
    const text = el.textContent?.trim() ?? '';
    const ok = typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text);
    if (ok) {
      matches.push(el);
    }
  }
  return matches;
}

export function findButtonByText(container: ParentNode, pattern: string | RegExp): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
  for (const btn of buttons) {
    const text = btn.textContent?.trim() ?? '';
    const aria = btn.getAttribute('aria-label') ?? '';
    const combined = `${text} ${aria}`;
    if (typeof pattern === 'string' ? combined.includes(pattern) : pattern.test(combined)) {
      return btn;
    }
  }
  return null;
}

// --- Opaque-Box Contract Export Resolution Helper ---

export function pickExport<T = (...args: unknown[]) => unknown>(
  mod: Record<string, unknown>,
  candidates: string[],
  moduleLabel: string,
): T {
  for (const name of candidates) {
    if (mod[name] !== undefined) {
      return mod[name] as T;
    }
  }
  if (mod.default && typeof mod.default === 'object') {
    const def = mod.default as Record<string, unknown>;
    for (const name of candidates) {
      if (def[name] !== undefined) {
        return def[name] as T;
      }
    }
  }
  throw new Error(
    `Missing expected contract export [${candidates.join(' | ')}] in ${moduleLabel}. ` +
      `Available exports: [${Object.keys(mod).join(', ')}]`,
  );
}

export function pickOptionalExport<T = unknown>(
  mod: Record<string, unknown>,
  candidates: string[],
): T | undefined {
  for (const name of candidates) {
    if (mod[name] !== undefined) {
      return mod[name] as T;
    }
  }
  return undefined;
}
