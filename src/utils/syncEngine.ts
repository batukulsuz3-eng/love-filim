export interface DriftInput {
  localTime: number;
  remoteTime: number;
  isPlaying: boolean;
  lastUpdatedMs: number;
  nowMs: number;
  playbackRate: number;
  driftThresholdSec?: number;
}

export interface DriftDecision {
  expectedRemoteTime: number;
  driftSeconds: number;
  shouldSeek: boolean;
}

/**
 * Computes expected playback position from room state and avoids jittery seeks
 * when time difference is within threshold.
 */
export function computeDriftCorrection(input: DriftInput): DriftDecision {
  const threshold = input.driftThresholdSec ?? 1.5;
  const elapsedSec =
    input.isPlaying && input.lastUpdatedMs > 0
      ? Math.max(0, (input.nowMs - input.lastUpdatedMs) / 1000) * (input.playbackRate || 1)
      : 0;

  // Cap extrapolation to 15 seconds to protect against stale timestamps
  const safeElapsed = Math.min(elapsedSec, 15);
  const expectedRemoteTime = Math.max(0, input.remoteTime + safeElapsed);
  const driftSeconds = Math.abs(input.localTime - expectedRemoteTime);

  return {
    expectedRemoteTime,
    driftSeconds,
    shouldSeek: driftSeconds > threshold,
  };
}

export function canControlPlayback(params: {
  userId?: string | null;
  ownerId?: string | null;
  ownerOnlyControl: boolean;
}): boolean {
  if (!params.userId) return false;
  if (!params.ownerOnlyControl) return true;
  return params.userId === params.ownerId;
}

export function shouldApplyRemoteAction(params: {
  incomingActionId?: string;
  lastLocalActionId?: string;
  incomingUpdatedMs: number;
  lastAppliedUpdatedMs: number;
}): boolean {
  if (params.incomingActionId && params.incomingActionId === params.lastLocalActionId) {
    return false;
  }
  if (params.incomingUpdatedMs > 0 && params.incomingUpdatedMs < params.lastAppliedUpdatedMs) {
    return false;
  }
  return true;
}
