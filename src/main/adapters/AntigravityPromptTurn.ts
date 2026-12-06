import type { AntigravityAcpClient } from './AntigravityAcpClient';
import type { AntigravityTurnEnd } from './AntigravityTurnStream';

/** ACP steering can settle the original prompt before the steering prompt finishes. */
export class AntigravityPromptTurn {
  private pending = 0;
  private accepting = true;
  private next = 0;
  private latest = 0;
  private end?: AntigravityTurnEnd;
  private primaryError?: unknown;
  private steering = false;
  private readonly sent = new Map<string, { text: string; result: Promise<void> }>();

  constructor(private readonly client: AntigravityAcpClient, private readonly sessionId: string,
    private readonly finish: (end: AntigravityTurnEnd) => void) {}

  start(prompt: unknown[]) {
    if (this.next) throw new Error('ANTIGRAVITY_ACP_BUSY');
    void this.request(prompt, true).catch(() => undefined);
  }

  steer(id: string, text: string, applied: () => void) {
    if (!this.accepting || !this.pending || this.client.closed) return Promise.reject(new Error('GUIDANCE_NOT_AVAILABLE'));
    const previous = this.sent.get(id);
    if (previous) return previous.text === text ? previous.result : Promise.reject(new Error('GUIDANCE_NOT_AVAILABLE'));
    if (this.steering || this.sent.size >= 64) return Promise.reject(new Error('GUIDANCE_NOT_AVAILABLE'));
    this.steering = true;
    const result = this.request([{ type: 'text', text }], false, applied).finally(() => { this.steering = false; });
    this.sent.set(id, { text, result });
    return result;
  }

  close() { this.accepting = false; }

  private async request(prompt: unknown[], primary: boolean, applied?: () => void) {
    const index = ++this.next;
    this.pending++;
    try {
      // Like the original prompt, a steering prompt is owned by cancellation, not a handshake timeout.
      const result = await this.client.request('session/prompt', { sessionId: this.sessionId, prompt }, 0);
      if (!this.accepting && !primary) throw new Error('GUIDANCE_NOT_AVAILABLE');
      if (result.stopReason === 'cancelled' && !primary) throw new Error('GUIDANCE_NOT_AVAILABLE');
      if (index > this.latest) { this.latest = index; this.end = { stopReason: result.stopReason }; }
      applied?.();
    } catch (error) {
      if (primary) this.primaryError = error;
      throw error;
    } finally {
      if (--this.pending === 0) {
        this.accepting = false;
        this.finish(this.primaryError ? { error: this.primaryError } : this.end ?? { error: new Error('ANTIGRAVITY_ACP_CLOSED') });
      }
    }
  }
}
