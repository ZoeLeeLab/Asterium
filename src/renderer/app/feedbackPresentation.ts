export type FeedbackTone = 'info' | 'success' | 'warning' | 'error';

/** Presentation only: use an existing outcome, never infer success or failure from prose. */
export function feedbackToneForState(state: string | undefined, fallback: FeedbackTone = 'info'): FeedbackTone {
  if (state === 'failed' || state === 'error') return 'error';
  if (['uncertain', 'unknown', 'blocked', 'needs_sync', 'interrupted', 'unavailable', 'unsupported', 'waiting_approval', 'unconfigured'].includes(state ?? '')) return 'warning';
  if (['succeeded', 'success', 'complete', 'completed', 'connected', 'ready', 'delivered', 'submitted', 'downloaded', 'up-to-date'].includes(state ?? '')) return 'success';
  if (['cancelled', 'skipped', 'paused', 'idle', 'running', 'queued', 'preparing', 'starting', 'checking', 'waiting', 'exchanging'].includes(state ?? '')) return 'info';
  return fallback;
}
