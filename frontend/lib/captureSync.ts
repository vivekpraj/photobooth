export interface ClockSyncSample {
  rttMs: number;
  offsetMs: number; // serverTime - localMidpoint
}

export function computeClockOffsetSample(
  clientSentAt: number,
  serverTime: number,
  clientReceivedAt: number
): ClockSyncSample {
  const rttMs = Math.max(0, clientReceivedAt - clientSentAt);
  const localMidpoint = clientSentAt + rttMs / 2;
  const offsetMs = serverTime - localMidpoint;
  return { rttMs, offsetMs };
}

export function aggregateClockOffsets(samples: ClockSyncSample[]): number {
  if (samples.length === 0) return 0;
  const sortedByRtt = [...samples].sort((a, b) => a.rttMs - b.rttMs);
  // Keep fastest half to discard network jitter spikes.
  const bestHalf = sortedByRtt.slice(0, Math.max(1, Math.ceil(sortedByRtt.length / 2)));
  const offsets = bestHalf.map((s) => s.offsetMs).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  if (offsets.length % 2 === 1) {
    return Math.round(offsets[mid]);
  }
  return Math.round((offsets[mid - 1] + offsets[mid]) / 2);
}

export function getLocalCaptureTimeMs(
  captureAtServerMs: number,
  serverOffsetMs: number
): number {
  return captureAtServerMs - serverOffsetMs;
}

export interface ScheduledCaptureHandle {
  cancel: () => void;
}

export function scheduleCaptureCountdown(params: {
  captureAtServerMs: number;
  serverOffsetMs: number;
  nowFn?: () => number;
  onTick: (secondsRemaining: number) => void;
  onCapture: () => void;
}): ScheduledCaptureHandle {
  const nowFn = params.nowFn ?? (() => Date.now());
  const targetLocalMs = getLocalCaptureTimeMs(
    params.captureAtServerMs,
    params.serverOffsetMs
  );

  let cancelled = false;
  let lastReportedSec = -1;

  const updateCountdown = () => {
    if (cancelled) return;
    const remainingMs = Math.max(0, targetLocalMs - nowFn());
    const sec = Math.min(3, Math.max(1, Math.ceil(remainingMs / 1000)));
    if (remainingMs > 0 && sec !== lastReportedSec) {
      lastReportedSec = sec;
      params.onTick(sec);
    }
  };

  updateCountdown();
  const intervalId = setInterval(updateCountdown, 100);
  const delayMs = Math.max(0, targetLocalMs - nowFn());
  const timeoutId = setTimeout(() => {
    if (cancelled) return;
    clearInterval(intervalId);
    params.onCapture();
  }, delayMs);

  return {
    cancel: () => {
      cancelled = true;
      clearInterval(intervalId);
      clearTimeout(timeoutId);
    },
  };
}
