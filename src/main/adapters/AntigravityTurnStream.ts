import type { AntigravityEventPayload } from './AntigravityNativeEvents';

export interface AntigravityChunk { kind: 'text' | 'thought'; text: string; truncated?: boolean }
export type AntigravityTurnEnd = { stopReason: unknown } | { error: unknown };

/** One foreground turn only. Adjacent chunks coalesce before IPC or React see them. */
export class AntigravityTurnStream {
  private chunks: Array<AntigravityChunk | { kind: 'event'; event: AntigravityEventPayload }> = [];
  private textLength = 0;
  private thoughtLength = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private wake?: () => void;
  private ready = false;
  private suppressed = false;
  private end?: AntigravityTurnEnd;

  constructor(private readonly fail: (error: Error) => void, private readonly interval = 75) {}

  push(kind: AntigravityChunk['kind'], text: string) {
    if (this.end || this.suppressed || !text) return;
    let truncated = false;
    if (kind === 'text') {
      this.textLength += text.length;
      if (this.textLength > 1024 * 1024) return this.overflow();
    } else {
      const remaining = Math.max(0, 200_000 - this.thoughtLength);
      truncated = text.length > remaining;
      text = text.slice(0, remaining);
      this.thoughtLength += text.length;
    }
    const last = this.chunks.at(-1);
    if (last?.kind === kind) {
      last.text += text;
      last.truncated ||= truncated;
    } else {
      // Alternating malformed/excessive updates cannot grow an unbounded queue.
      if (this.chunks.length >= 512) return this.overflow();
      this.chunks.push({ kind, text, ...(truncated ? { truncated: true } : {}) });
    }
    if (!this.ready && !this.timer) this.timer = setTimeout(() => {
      this.timer = undefined;
      this.signal();
    }, this.interval);
  }

  control(event: AntigravityEventPayload) {
    if (this.end || this.suppressed) return;
    const last = this.chunks.at(-1);
    if (event.type === 'tool.progress' && last?.kind === 'event' && last.event.type === 'tool.progress'
      && last.event.toolCallId === event.toolCallId) last.event = event;
    else if (event.type === 'plan.updated' && event.status !== 'waiting_user' && last?.kind === 'event' && last.event.type === 'plan.updated') last.event = event;
    else {
      if (this.chunks.length >= 512) return this.overflow();
      this.chunks.push({ kind: 'event', event });
    }
    if (event.type === 'tool.progress' || event.type === 'plan.updated' && event.status !== 'waiting_user') {
      if (!this.ready && !this.timer) this.timer = setTimeout(() => { this.timer = undefined; this.signal(); }, this.interval);
      return;
    }
    clearTimeout(this.timer); this.timer = undefined;
    this.signal();
  }

  finish(end: AntigravityTurnEnd) {
    if (this.end) return;
    this.end = end;
    clearTimeout(this.timer); this.timer = undefined;
    this.signal();
  }

  /** Stop accepting display data; the official cancel/timeout still settles the turn. */
  suppress() {
    this.suppressed = true;
    this.chunks = [];
    clearTimeout(this.timer); this.timer = undefined;
    if (!this.end) this.ready = false;
  }

  async read(): Promise<{ chunks: Array<AntigravityChunk | { kind: 'event'; event: AntigravityEventPayload }>; end?: AntigravityTurnEnd }> {
    if (!this.ready) await new Promise<void>(resolve => { this.wake = resolve; });
    this.wake = undefined;
    this.ready = false;
    const chunks = this.chunks;
    this.chunks = [];
    return { chunks, ...(this.end ? { end: this.end } : {}) };
  }

  dispose() {
    this.suppress();
    if (!this.end) this.finish({ error: new Error('ANTIGRAVITY_ACP_CLOSED') });
  }

  private signal() { this.ready = true; this.wake?.(); }
  private overflow() {
    const error = new Error('ANTIGRAVITY_ACP_INVALID');
    this.chunks = [];
    this.finish({ error });
    this.fail(error);
  }
}
