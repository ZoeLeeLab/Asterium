import type { PartnerAdapter } from './adapters/PartnerAdapter';

export class AdapterHost {
  private readonly adapters = new Map<string, PartnerAdapter>();
  private readonly runAdapters = new Map<string, PartnerAdapter>();
  private readonly sessionAdapters = new Map<string, PartnerAdapter>();
  private readonly conversationAdapters = new Map<string, Set<PartnerAdapter>>();

  trackConversation(partnerId: string, conversationId: string, adapter: PartnerAdapter) {
    const key = JSON.stringify([partnerId, conversationId]);
    const adapters = this.conversationAdapters.get(key) ?? new Set<PartnerAdapter>();
    adapters.add(adapter);
    this.conversationAdapters.set(key, adapters);
  }

  get(key: string) {
    return this.adapters.get(key);
  }

  set(key: string, adapter: PartnerAdapter) {
    this.adapters.set(key, adapter);
    return adapter;
  }

  values() {
    return this.adapters.values();
  }

  bindRun(runId: string, adapter: PartnerAdapter) {
    this.runAdapters.set(runId, adapter);
  }

  adapterForRun(runId: string) {
    return this.runAdapters.get(runId);
  }

  releaseRun(runId: string) {
    this.runAdapters.delete(runId);
  }

  bindSession(partnerId: string, conversationId: string, sessionId: string, adapter: PartnerAdapter) {
    this.sessionAdapters.set(sessionKey(partnerId, conversationId, sessionId), adapter);
  }

  adapterForSession(partnerId: string, conversationId: string, sessionId: string) {
    return this.sessionAdapters.get(sessionKey(partnerId, conversationId, sessionId));
  }

  async releaseConversation(partnerId: string, conversationId: string) {
    const prefix = JSON.stringify([partnerId, conversationId]).slice(0, -1) + ',';
    const selected = new Set([...this.sessionAdapters].filter(([key]) => key.startsWith(prefix)).map(([, adapter]) => adapter));
    const key = JSON.stringify([partnerId, conversationId]);
    for (const adapter of this.conversationAdapters.get(key) ?? []) selected.add(adapter);
    if ([...this.runAdapters.values()].some(adapter => selected.has(adapter))) throw new Error('CONVERSATION_WORKSPACE_BUSY');
    for (const adapter of selected) {
      await adapter.dispose?.();
      for (const [key, value] of this.adapters) if (value === adapter) this.adapters.delete(key);
      for (const [key, value] of this.sessionAdapters) if (value === adapter) this.sessionAdapters.delete(key);
    }
    this.conversationAdapters.delete(key);
  }

  async dispose() {
    const unique = [...new Set(this.adapters.values())];
    this.runAdapters.clear();
    this.sessionAdapters.clear();
    this.adapters.clear();
    this.conversationAdapters.clear();
    await Promise.all(unique.map((adapter) => adapter.dispose?.()));
  }
}

function sessionKey(partnerId: string, conversationId: string, sessionId: string) {
  return JSON.stringify([partnerId, conversationId, sessionId]);
}
