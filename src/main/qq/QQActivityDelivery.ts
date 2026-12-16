import type { QQActivity } from '../../shared/qq';

/** Only the QQ UI stream is batched. Approval, failure and cancellation flush
 * preceding text synchronously; canonical results never depend on this buffer. */
export class QQActivityDelivery {
  private readonly pending = new Map<string, QQActivity>();
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  constructor(private readonly publish: (activity: QQActivity) => void) {}
  send(activity: QQActivity) {
    if (this.closed) return;
    const { event, jobId } = activity,
      previous = this.pending.get(jobId);
    if (event.type === 'text.delta' || event.type === 'reasoning.delta') {
      if (
        previous?.event.type === event.type &&
        previous.event.runId === event.runId &&
        previous.event.text.length + event.text.length <= 16_000 &&
        (event.type !== 'reasoning.delta' ||
          (previous.event.type === 'reasoning.delta' &&
            previous.event.reasoningId === event.reasoningId))
      ) {
        this.pending.set(jobId, {
          ...activity,
          event: { ...event, text: previous.event.text + event.text },
        });
      } else {
        this.flush(jobId);
        this.pending.set(jobId, activity);
      }
      if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = undefined;
          for (const id of this.pending.keys()) this.flush(id);
        }, 50);
        this.timer.unref?.();
      }
      return;
    }
    this.flush(jobId);
    this.publish(activity);
  }
  private flush(id: string) {
    const activity = this.pending.get(id);
    if (activity) {
      this.pending.delete(id);
      this.publish(activity);
    }
  }
  dispose() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.pending.clear();
  }
}
