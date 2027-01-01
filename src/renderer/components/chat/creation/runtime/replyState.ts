import { createContext } from 'react';
import { loadCreationProgress } from '../../../../app/creationProgress';

// A store belongs to a single reply. Components subscribe by variable name,
// never by conversation. A streaming click takes precedence over restored state.
export class ReplyState {
  private values = new Map<string,string>();
  private listeners = new Map<string,Set<() => void>>();
  private save?: Awaited<ReturnType<typeof loadCreationProgress>>['save'];
  private queued = false;
  private changed = false;
  private temporary = false;
  constructor(readonly conversationId: string, readonly partnerId: string) {}
  read = (key: string) => key === '$temporary' ? String(this.temporary) : this.values.get(key);
  subscribe(key: string, cb: () => void) {
    if (!key) return () => {};
    const group = this.listeners.get(key) ?? new Set();
    group.add(cb);
    this.listeners.set(key, group);
    return () => {
      group.delete(cb);
      if (!group.size) this.listeners.delete(key);
    };
  }
  private failed = () => {
    this.temporary = true;
    this.listeners.get('$temporary')?.forEach(cb => cb());
  };
  private persist() {
    if (!this.save || this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      void this.save?.(JSON.stringify([...this.values])).catch(this.failed);
    });
  }
  change(key: string, value: string) {
    if (!this.values.has(key) && this.values.size >= 64) { this.failed(); return; }
    this.values.set(key, value);
    this.changed = true;
    this.listeners.get(key)?.forEach(cb => cb());
    this.persist();
  }
  connect(scope: string, source: string) {
    let cancelled = false;
    void loadCreationProgress(scope, -1, source).then(storage => {
      if (cancelled) return;
      const saved = storage.saved;
      if (typeof saved === 'string' && saved.length <= 32768) {
        const entries: unknown = JSON.parse(saved);
        if (Array.isArray(entries)) for (const item of entries.slice(0,64)) {
          if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'string'
            || item[1].length > 64 || this.values.size >= 64 || this.values.has(item[0])) continue;
          this.values.set(item[0],item[1]);
          this.listeners.get(item[0])?.forEach(cb => cb());
        }
      }
      this.save = storage.save;
      if (this.changed) this.persist();
    }).catch(() => { if (!cancelled) this.failed(); });
    return () => { cancelled = true; };
  }
}

export const ReplyContext = createContext<ReplyState | null>(null);
