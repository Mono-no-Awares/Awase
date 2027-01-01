import { useEffect, useState } from "react";

export interface LiveTelemetryFrame {
  isPlaying: boolean;
  metaSeq: number;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  peak: number;
  rmsLeft: number;
  rmsRight: number;
  bufferedPct: number;
  spectrum: number[];
  updatedAt: number;
}

export interface TelemetryProgressSnapshot {
  positionMs: number;
  durationMs: number;
  bufferedPct: number;
  isPlaying: boolean;
}

type FrameListener = (frame: LiveTelemetryFrame) => void;
type ProgressListener = (snap: TelemetryProgressSnapshot) => void;

const EMPTY_SPECTRUM: number[] = new Array(32).fill(0);

let liveFrame: LiveTelemetryFrame = {
  isPlaying: false,
  metaSeq: 0,
  positionMs: 0,
  durationMs: 0,
  volume: 0.8,
  muted: false,
  peak: 0,
  rmsLeft: 0,
  rmsRight: 0,
  bufferedPct: 100,
  spectrum: EMPTY_SPECTRUM,
  updatedAt: 0,
};

let progressSnap: TelemetryProgressSnapshot = {
  positionMs: 0,
  durationMs: 0,
  bufferedPct: 100,
  isPlaying: false,
};

let lastNotifiedPosMs = 0;

const frameListeners = new Set<FrameListener>();
const progressListeners = new Set<ProgressListener>();

export function getLiveTelemetryFrame(): LiveTelemetryFrame {
  return liveFrame;
}

export function getTelemetryProgress(): TelemetryProgressSnapshot {
  return progressSnap;
}

export function updateLiveTelemetryFrame(
  patch: Partial<LiveTelemetryFrame>,
  forceProgress = false
): void {
  if (patch.isPlaying !== undefined) liveFrame.isPlaying = patch.isPlaying;
  if (patch.metaSeq !== undefined) liveFrame.metaSeq = patch.metaSeq;
  if (patch.positionMs !== undefined) liveFrame.positionMs = patch.positionMs;
  if (patch.durationMs !== undefined) liveFrame.durationMs = patch.durationMs;
  if (patch.volume !== undefined) liveFrame.volume = patch.volume;
  if (patch.muted !== undefined) liveFrame.muted = patch.muted;
  if (patch.peak !== undefined) liveFrame.peak = patch.peak;
  if (patch.rmsLeft !== undefined) liveFrame.rmsLeft = patch.rmsLeft;
  if (patch.rmsRight !== undefined) liveFrame.rmsRight = patch.rmsRight;
  if (patch.bufferedPct !== undefined) liveFrame.bufferedPct = patch.bufferedPct;
  if (patch.spectrum !== undefined && patch.spectrum.length > 0) {
    liveFrame.spectrum = patch.spectrum;
  } else if (patch.isPlaying === false) {
    liveFrame.spectrum = EMPTY_SPECTRUM;
  }
  liveFrame.updatedAt = typeof performance !== "undefined" ? performance.now() : Date.now();

  frameListeners.forEach((fn) => fn(liveFrame));

  const posDelta = Math.abs(liveFrame.positionMs - lastNotifiedPosMs);
  const progressChanged =
    forceProgress ||
    progressSnap.isPlaying !== liveFrame.isPlaying ||
    progressSnap.durationMs !== liveFrame.durationMs ||
    progressSnap.bufferedPct !== liveFrame.bufferedPct ||
    (posDelta >= 240 && (liveFrame.isPlaying || posDelta > 0)) ||
    (liveFrame.positionMs === 0 && progressSnap.positionMs !== 0);

  if (progressChanged) {
    lastNotifiedPosMs = liveFrame.positionMs;
    progressSnap = {
      positionMs: liveFrame.positionMs,
      durationMs: liveFrame.durationMs,
      bufferedPct: liveFrame.bufferedPct,
      isPlaying: liveFrame.isPlaying,
    };
    progressListeners.forEach((fn) => fn(progressSnap));
  }
}

export function subscribeTelemetryFrame(listener: FrameListener): () => void {
  frameListeners.add(listener);
  return () => {
    frameListeners.delete(listener);
  };
}

export function useTelemetryProgress(): TelemetryProgressSnapshot {
  const [snap, setSnap] = useState<TelemetryProgressSnapshot>(() => progressSnap);
  useEffect(() => {
    setSnap(progressSnap);
    progressListeners.add(setSnap);
    return () => {
      progressListeners.delete(setSnap);
    };
  }, []);
  return snap;
}
