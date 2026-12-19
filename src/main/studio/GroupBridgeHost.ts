import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { GroupBridgeConfiguration } from '../../shared/groupBridge';
import { groupHistoryQuerySchema } from '../../shared/groupQuery';
import { GroupBridgeService } from './GroupBridgeService';

const prefix = '/group-bridge/v1';
const helloSchema = z.object({ protocolVersion: z.literal(1), capabilities: z.unknown() }).strict();
const reportSchema = z.object({ claimToken: z.string().uuid(), state: z.enum(['running', 'waiting_host', 'unknown']), nativeThreadId: z.string().min(1).max(200).optional() }).strict();
const resultSchema = z.object({ claimToken: z.string().uuid(), result: z.unknown() }).strict();

/** Separate listener and credential scope. Stopping it cannot close legacy MCP or single-chat tools. */
export class GroupBridgeHost {
  private server?: Server;
  private error?: string;
  private stopping = new AbortController();
  private mutation = Promise.resolve();
  private readonly polls = new Set<string>();
  private readonly requests = new Map<string, { start: number; count: number }>();
  private active = 0;
  constructor(readonly service: GroupBridgeService) {}
  async status() { return { ...await this.service.status(), running: Boolean(this.server?.listening), ...(this.error ? { error: this.error } : {}) }; }
  configure(config: GroupBridgeConfiguration) {
    const next = this.mutation.then(async () => { await this.service.configure(config); await this.stop(); if (config.enabled) await this.listen(config); return this.status(); });
    this.mutation = next.then(() => undefined, () => undefined); return next;
  }
  async restore() { const config = await this.service.configuration(); if (config.enabled && !this.server) await this.listen(config); }
  private async listen(config: GroupBridgeConfiguration) {
    this.error = undefined; this.stopping = new AbortController();
    const server = this.server = createServer((request, response) => { void this.handle(request, response, config); });
    server.requestTimeout = 30_000; server.headersTimeout = 10_000; server.keepAliveTimeout = 5_000;
    try {
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(config.port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); }); });
      const address = server.address();
      if (address && typeof address !== 'string' && config.port !== address.port) {
        config.port = address.port; await this.service.access.configure(config);
      }
    } catch { this.error = 'GROUP_BRIDGE_LISTEN_FAILED'; await this.stop(); throw new Error(this.error); }
  }
  private async stop() {
    this.stopping.abort(); this.polls.clear(); this.requests.clear();
    const server = this.server; this.server = undefined;
    if (server?.listening) await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
  private consume(id: string) {
    const now = Date.now(); for (const [key, item] of this.requests) if (now - item.start >= 60_000) this.requests.delete(key);
    const item = this.requests.get(id) ?? { start: now, count: 0 }; this.requests.set(id, item); return ++item.count <= 180;
  }
  private async handle(request: IncomingMessage, response: ServerResponse, config: GroupBridgeConfiguration) {
    let longPoll = false, shortSlot = false, connectionId = '';
    try {
      const url = new URL(request.url ?? '/', `http://127.0.0.1:${config.port}`);
      const hosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
      if (config.publicOrigin) hosts.add(new URL(config.publicOrigin).host);
      if (!hosts.has(request.headers.host ?? '') || (request.headers.origin !== undefined && request.headers.origin !== config.publicOrigin
        && request.headers.origin !== `http://127.0.0.1:${config.port}` && request.headers.origin !== `http://localhost:${config.port}`)) return reply(response, 403, { error: 'GROUP_BRIDGE_ORIGIN_REJECTED' });
      if (!url.pathname.startsWith(prefix + '/')) return reply(response, 404, { error: 'GROUP_BRIDGE_NOT_FOUND' });
      connectionId = header(request, 'x-asterium-connection-id');
      const key = /^Bearer (group_[A-Za-z0-9_-]{43})$/.exec(header(request, 'authorization'))?.[1] ?? '';
      let connection;
      try { connection = this.service.authenticate(connectionId, key); }
      catch (cause) {
        if (cause instanceof Error && cause.message === 'GROUP_BRIDGE_PARTNERS_NOT_READY') return reply(response, 503, { error: cause.message });
        if (!this.consume('unauthenticated')) return reply(response, 429, { error: 'GROUP_BRIDGE_RATE_LIMITED' });
        return reply(response, 401, { error: 'GROUP_BRIDGE_UNAUTHORIZED' });
      }
      if (!this.consume(connectionId)) return reply(response, 429, { error: 'GROUP_BRIDGE_RATE_LIMITED' });
      const instanceId = header(request, 'x-asterium-instance-id');
      // Read-only tools reuse the connection's scopes without joining or
      // replacing its queue consumer. They cannot acknowledge or claim jobs.
      if ((request.method === 'GET' && url.pathname === prefix + '/query/rooms') || (request.method === 'POST' && url.pathname === prefix + '/query/history')) {
        if (this.active >= 8) return reply(response, 429, { error: 'GROUP_BRIDGE_BUSY' });
        this.active++; shortSlot = true;
        return reply(response, 200, url.pathname.endsWith('/rooms') ? await this.service.listRooms(connection)
          : await this.service.readHistory(connection, groupHistoryQuerySchema.parse(await body(request))));
      }
      if (!/^[A-Za-z0-9_-]{8,120}$/.test(instanceId)) throw new Error('GROUP_BRIDGE_INSTANCE_REQUIRED');
      const path = url.pathname.slice(prefix.length);
      if (!(request.method === 'GET' && path === '/jobs')) {
        if (this.active >= 8) return reply(response, 429, { error: 'GROUP_BRIDGE_BUSY' });
        this.active++; shortSlot = true;
      }
      if (request.method === 'POST' && path === '/hello') {
        const value = helloSchema.parse(await body(request));
        return reply(response, 200, this.service.hello(connection, instanceId, value.capabilities));
      }
      this.service.touch(connection, instanceId);
      if (request.method === 'POST' && path === '/heartbeat') return reply(response, 200, { ok: true });
      if (request.method === 'GET' && path === '/rooms') return reply(response, 200, await this.service.listRooms(connection));
      if (request.method === 'POST' && path === '/history') return reply(response, 200, await this.service.readHistory(connection, groupHistoryQuerySchema.parse(await body(request))));
      if (request.method === 'GET' && path === '/recover') return reply(response, 200, { jobs: await this.service.recover(connection) });
      if (request.method === 'GET' && path === '/jobs') {
        if (this.polls.has(connectionId) || this.polls.size >= 16) return reply(response, 409, { error: 'GROUP_BRIDGE_POLL_ACTIVE' });
        const waitMs = Number(url.searchParams.get('waitMs') ?? '20000');
        if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > 20_000) throw new Error('GROUP_BRIDGE_WAIT_INVALID');
        longPoll = true; this.polls.add(connectionId);
        let job = await this.service.offer(connection);
        if (!job && waitMs && !this.stopping.signal.aborted) {
          await new Promise<void>(resolve => {
            const finish = () => { clearTimeout(timer); unsubscribe(); this.stopping.signal.removeEventListener('abort', finish); response.removeListener('close', finish); resolve(); };
            const unsubscribe = this.service.subscribe(finish);
            const timer = setTimeout(finish, waitMs); this.stopping.signal.addEventListener('abort', finish, { once: true }); response.once('close', finish);
          });
          connection = this.service.authenticate(connectionId, key);
          job = await this.service.offer(connection);
        }
        return reply(response, 200, { job: job ?? null });
      }
      {
        const match = /^\/jobs\/([A-Za-z0-9_-]{1,200})(?:\/(accept|status|result))?$/.exec(path);
        if (!match) return reply(response, 404, { error: 'GROUP_BRIDGE_NOT_FOUND' });
        const [, jobId, action] = match;
        if (request.method === 'GET' && !action) return reply(response, 200, { job: await this.service.state(connection, jobId) });
        if (request.method !== 'POST') return reply(response, 405, { error: 'GROUP_BRIDGE_METHOD_INVALID' });
        if (action === 'accept') return reply(response, 200, await this.service.accept(connection, jobId, instanceId));
        if (action === 'status') {
          const input = reportSchema.parse(await body(request));
          return reply(response, 200, await this.service.report(connection, jobId, input.claimToken, input.state, input.nativeThreadId));
        }
        if (action === 'result') {
          const input = resultSchema.parse(await body(request));
          return reply(response, 200, await this.service.submit(connection, jobId, input.claimToken, input.result));
        }
        return reply(response, 404, { error: 'GROUP_BRIDGE_NOT_FOUND' });
      }
    } catch (cause) {
      const code = cause instanceof Error && /^(GROUP_BRIDGE|STUDIO|PROJECT)_[A-Z_]+$/.test(cause.message) ? cause.message : 'GROUP_BRIDGE_REQUEST_INVALID';
      reply(response, /UNAUTHORIZED/.test(code) ? 401 : /NOT_FOUND/.test(code) ? 404 : /CONFLICT|CANCELLED|ACTIVE|CHANGED|STALE|CLAIM/.test(code) ? 409 : 400, { error: code });
    } finally { if (longPoll) this.polls.delete(connectionId); if (shortSlot) this.active--; }
  }
  async dispose() { await this.mutation; await this.stop(); await this.service.dispose(); }
}
function header(request: IncomingMessage, key: string) { const value = request.headers[key]; return typeof value === 'string' ? value : ''; }
function reply(response: ServerResponse, status: number, value: object) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(status === 429 ? { 'Retry-After': '5' } : {}) }); response.end(JSON.stringify(value));
}
async function body(request: IncomingMessage) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new Error('GROUP_BRIDGE_JSON_REQUIRED');
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) { const buffer = Buffer.from(chunk); size += buffer.length; if (size > 1_048_576) throw new Error('GROUP_BRIDGE_REQUEST_TOO_LARGE'); chunks.push(buffer); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
