import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { AtomicJsonStore } from '../storage/AtomicJsonStore';
import { groupBridgeResultSchema, type GroupBridgeHostPort, type GroupBridgePublicJob, type GroupBridgeResult } from '../../shared/groupBridge';

interface PendingResult { jobId: string; claimToken: string; result: GroupBridgeResult }
interface ClientState { version: 1; instanceId: string; pending: PendingResult[] }
export interface GroupBridgeConnectorOptions {
  url: string; connectionId: string; key: string; stateFile: string;
  /** True only when aborting HostPort.run really cancels its native run. */
  cancellation?: boolean;
  fetcher?: typeof fetch;
  onStatus?: (state: 'connected' | 'disconnected' | 'unauthorized' | 'unknown' | 'stopped') => void;
}

/** Transport loop only. The caller supplies a native queue/session implementation, never a shell command. */
export class GroupBridgeConnector {
  private readonly state: AtomicJsonStore<ClientState>;
  private value?: ClientState;
  private readonly url: string;
  private active = false;
  constructor(private readonly options: GroupBridgeConnectorOptions, private readonly host: GroupBridgeHostPort) {
    const url = new URL(options.url);
    if (url.username || url.password || url.search || url.hash || url.pathname.replace(/\/$/u, '') !== '/group-bridge/v1'
      || !(url.protocol === 'https:' || url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error('GROUP_BRIDGE_URL_INVALID');
    this.url = url.href.replace(/\/$/u, '');
    this.state = new AtomicJsonStore({ filePath: options.stateFile, empty: () => ({ version: 1, instanceId: randomUUID(), pending: [] }), decode: raw => {
      const value = raw as ClientState;
      if (value?.version !== 1 || typeof value.instanceId !== 'string' || !Array.isArray(value.pending)
        || value.pending.some(item => typeof item.jobId !== 'string' || typeof item.claimToken !== 'string' || !groupBridgeResultSchema.safeParse(item.result).success)) throw new Error('GROUP_BRIDGE_CLIENT_STATE_INVALID');
      return value;
    } });
  }
  private async request<T>(path: string, signal: AbortSignal, value?: object): Promise<T> {
    const response = await (this.options.fetcher ?? fetch)(this.url + path, {
      method: value ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
      headers: { Authorization: `Bearer ${this.options.key}`, 'X-Asterium-Connection-Id': this.options.connectionId,
        'X-Asterium-Instance-Id': this.value!.instanceId, ...(value ? { 'Content-Type': 'application/json' } : {}) },
      ...(value ? { body: JSON.stringify(value) } : {}),
    });
    if (Number(response.headers.get('Content-Length')) > 2_097_152) { await response.body?.cancel(); throw new Error('GROUP_BRIDGE_RESPONSE_TOO_LARGE'); }
    const reader = response.body?.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    if (reader) try {
      for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.length;
        if (size > 2_097_152) { await reader.cancel(); throw new Error('GROUP_BRIDGE_RESPONSE_TOO_LARGE'); } chunks.push(next.value); }
    } finally { reader.releaseLock(); }
    const text = Buffer.concat(chunks).toString('utf8');
    const payload = JSON.parse(text) as T & { error?: string };
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('GROUP_BRIDGE_UNAUTHORIZED');
      throw new Error(typeof payload.error === 'string' && /^(GROUP_BRIDGE|STUDIO|PROJECT)_[A-Z_]+$/.test(payload.error) ? payload.error : 'GROUP_BRIDGE_TRANSPORT_FAILED');
    }
    return payload;
  }
  private async saveResult(job: GroupBridgePublicJob, result: GroupBridgeResult) {
    this.value!.pending = this.value!.pending.filter(item => item.jobId !== job.jobId);
    this.value!.pending.push({ jobId: job.jobId, claimToken: job.claimToken!, result: groupBridgeResultSchema.parse(result) });
    await this.state.runExclusive(() => this.state.writeNow(this.value!));
  }
  private async flush(signal: AbortSignal) {
    for (const pending of [...this.value!.pending]) {
      try { await this.request(`/jobs/${pending.jobId}/result`, signal, { claimToken: pending.claimToken, result: pending.result }); }
      catch (error) {
        if (!(error instanceof Error) || !/CANCELLED|CLAIM_REQUIRED|JOB_NOT_FOUND|MEMBERSHIP|ROOM_ARCHIVED|ROOM_NOT_FOUND|PROJECT_NOT_FOUND/.test(error.message)) throw error;
      }
      this.value!.pending = this.value!.pending.filter(item => item.jobId !== pending.jobId);
      await this.state.runExclusive(() => this.state.writeNow(this.value!));
    }
  }
  async run(signal: AbortSignal) {
    if (this.active) throw new Error('GROUP_BRIDGE_CONNECTOR_ALREADY_RUNNING');
    this.active = true;
    try {
      this.value = await this.state.read(); await this.state.runExclusive(() => this.state.writeNow(this.value!));
      let failures = 0;
      while (!signal.aborted) {
        try {
          await this.request('/hello', signal, { protocolVersion: 1, capabilities: { isolatedSessions: true, cancellation: Boolean(this.options.cancellation), recovery: Boolean(this.host.recover) } });
          this.options.onStatus?.('connected');
          await this.flush(signal);
          const recovery = await this.request<{ jobs: GroupBridgePublicJob[] }>('/recover', signal);
          for (const job of recovery.jobs) {
            if (signal.aborted) break;
            const recovered = await this.host.recover?.(job);
            if (recovered) await this.saveResult(job, recovered);
            else { await this.request(`/jobs/${job.jobId}/status`, signal, { claimToken: job.claimToken, state: 'unknown' }); this.options.onStatus?.('unknown'); }
          }
          await this.flush(signal);
          // Heartbeats are network-only and never call the model or write the task database.
          const heartbeat = setInterval(() => { void this.request('/heartbeat', signal, {}).catch(() => undefined); }, 15_000);
          try {
            while (!signal.aborted) {
              const offered = await this.request<{ job: GroupBridgePublicJob | null }>('/jobs?waitMs=20000', signal);
              failures = 0;
              if (!offered.job) continue;
              const accepted = await this.request<{ fresh: boolean; job: GroupBridgePublicJob }>(`/jobs/${offered.job.jobId}/accept`, signal, {});
              if (!accepted.fresh) { this.options.onStatus?.('unknown'); continue; }
              await this.execute(accepted.job, signal);
              await this.flush(signal);
            }
          } finally { clearInterval(heartbeat); }
        } catch (error) {
          if (signal.aborted) break;
          if (error instanceof Error && error.message === 'GROUP_BRIDGE_UNAUTHORIZED') { this.options.onStatus?.('unauthorized'); throw error; }
          this.options.onStatus?.('disconnected');
          await sleep(Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)), undefined, { signal }).catch(() => undefined);
        }
      }
    } finally { this.active = false; this.options.onStatus?.('stopped'); }
  }
  private async execute(job: GroupBridgePublicJob, signal: AbortSignal) {
    const native = new AbortController();
    const stop = () => { if (this.options.cancellation) native.abort(); };
    signal.addEventListener('abort', stop, { once: true });
    let cancelled = false, checking = false;
    let lastStatus = 'running:';
    const watcher = setInterval(() => {
      if (checking || signal.aborted) return;
      checking = true;
      void this.request<{ job: GroupBridgePublicJob }>(`/jobs/${job.jobId}`, signal).then(value => {
        if (value.job.state === 'cancelled') { cancelled = true; stop(); }
      }).catch(error => {
        if (error instanceof Error && /CANCELLED|MEMBERSHIP|ROOM_NOT_FOUND|ROOM_ARCHIVED|UNAUTHORIZED/.test(error.message)) { cancelled = true; stop(); }
      }).finally(() => { checking = false; });
    }, 5_000);
    try {
      await this.request(`/jobs/${job.jobId}/status`, signal, { claimToken: job.claimToken, state: 'running' });
      const result = await this.host.run(job, {
        signal: native.signal,
        status: async (state, nativeThreadId) => {
          const key = `${state}:${nativeThreadId ?? ''}`; if (key === lastStatus) return;
          await this.request(`/jobs/${job.jobId}/status`, signal, { claimToken: job.claimToken, state, ...(nativeThreadId ? { nativeThreadId } : {}) }); lastStatus = key;
        },
        listRooms: () => this.request('/rooms', signal),
        readHistory: input => this.request('/history', signal, input),
      });
      if (!cancelled) await this.saveResult(job, result);
    } catch (error) {
      if (!cancelled && !signal.aborted) {
        // A thrown host callback is uncertain: do not infer failure or automatically replay the original turn.
        await this.request(`/jobs/${job.jobId}/status`, signal, { claimToken: job.claimToken, state: 'unknown' }).catch(() => undefined);
        this.options.onStatus?.('unknown');
      }
      if (error instanceof Error && error.message === 'GROUP_BRIDGE_UNAUTHORIZED') throw error;
    } finally { clearInterval(watcher); signal.removeEventListener('abort', stop); }
  }
}
