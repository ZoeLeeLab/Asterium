import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { StudioMcpConfiguration, StudioMcpStatus } from '../../shared/studioMcp';
import { StudioMcpAccessStore } from './StudioMcpAccessStore';
import { EXTERNAL_PARTNER_TOOLS_PATH, ExternalPartnerToolError, type ExternalPartnerTools } from '../runtime/ExternalPartnerTools';

const MAX_CONCURRENT_REQUESTS = 16;
const REQUESTS_PER_MINUTE = 120;

/** Loopback only. TLS and private network routing belong to the user's Tailscale Serve. */
export class StudioMcpHost {
  partnerTools?: ExternalPartnerTools;
  private server?: Server;
  private mutation = Promise.resolve();
  private restoration?: Promise<StudioMcpStatus>;
  private active = 0;
  private lastAuthenticatedAt?: string;
  private error?: string;
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly access: StudioMcpAccessStore, private readonly partnerExists: (id: string) => boolean) {}

  private async authenticate(token: string) {
    const identity = await this.access.authenticate(token);
    if (!this.partnerExists(identity.partnerId)) throw new Error('STUDIO_MCP_UNAUTHORIZED');
    return identity;
  }

  async status(): Promise<StudioMcpStatus> {
    const snapshot = await this.access.snapshot();
    const address = this.server?.address();
    if (address && typeof address !== 'string') snapshot.configuration.port = address.port;
    return { ...snapshot, running: Boolean(this.server?.listening),
      ...(this.lastAuthenticatedAt ? { lastAuthenticatedAt: this.lastAuthenticatedAt } : {}), ...(this.error ? { error: this.error } : {}) };
  }

  configure(configuration: StudioMcpConfiguration) {
    this.access.validate(configuration);
    return this.mutate(() => this.apply(configuration));
  }

  /** Restore the user's saved choice once per app launch; a failed bind has no retry loop. */
  restore() {
    return this.restoration ??= this.mutate(async () => {
      const { configuration } = await this.access.snapshot();
      return configuration.enabled ? this.apply(configuration) : this.status();
    });
  }

  private async apply(configuration: StudioMcpConfiguration) {
    configuration = { ...configuration };
    // This is the saved preference, independent from whether the socket can bind this time.
    await this.access.configure(configuration);
    await this.stop();
    this.error = undefined;
    if (!configuration.enabled) return this.status();
    const server = createServer((request, response) => { void this.handle(request, response, configuration); });
    server.requestTimeout = 10_000;
    server.headersTimeout = 10_000;
    server.keepAliveTimeout = 5_000;
    this.server = server;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(configuration.port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
      });
      const address = server.address();
      if (address && typeof address !== 'string') configuration.port = address.port;
    } catch {
      await this.stop();
      this.error = 'STUDIO_MCP_LISTEN_FAILED';
      throw new Error(this.error);
    }
    return this.status();
  }

  private mutate(operation: () => Promise<StudioMcpStatus>) {
    const next = this.mutation.then(operation);
    this.mutation = next.then(() => undefined, () => undefined);
    return next;
  }

  async dispose() { await this.mutation; await this.stop(); }

  private async stop() {
    const server = this.server;
    this.server = undefined;
    if (server?.listening) await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    this.windows.clear();
    this.lastAuthenticatedAt = undefined;
  }

  private async handle(request: IncomingMessage, response: ServerResponse, configuration: StudioMcpConfiguration) {
    const partnerTools = request.url === EXTERNAL_PARTNER_TOOLS_PATH ? this.partnerTools : undefined;
    if (!partnerTools) return reject(response, 404, 'NOT_FOUND');
    const hosts = new Set([`127.0.0.1:${configuration.port}`, `localhost:${configuration.port}`]);
    if (configuration.publicOrigin) hosts.add(new URL(configuration.publicOrigin).host);
    const origin = request.headers.origin;
    if (!hosts.has(request.headers.host ?? '') || (origin !== undefined && origin !== configuration.publicOrigin
      && origin !== `http://127.0.0.1:${configuration.port}` && origin !== `http://localhost:${configuration.port}`)) return reject(response, 403, 'ORIGIN_OR_HOST_REJECTED');
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return reject(response, 405, 'METHOD_NOT_ALLOWED');
    }
    if (this.active >= MAX_CONCURRENT_REQUESTS) return reject(response, 429, 'TOO_MANY_REQUESTS');
    this.active += 1;
    try {
      const token = bearer(request.headers.authorization ?? '');
      let identity;
      try { identity = await this.authenticate(token); } catch (cause) {
        if (cause instanceof Error && cause.message === 'STUDIO_MCP_DISABLED') return reject(response, 503, 'STUDIO_MCP_DISABLED');
        // No unauthenticated token strings are retained as rate-limit keys.
        if (!this.consume('unauthenticated', 20)) return reject(response, 429, 'TOO_MANY_REQUESTS');
        return reject(response, 401, 'STUDIO_MCP_UNAUTHORIZED');
      }
      if (!this.consume(identity.credentialId, REQUESTS_PER_MINUTE)) return reject(response, 429, 'TOO_MANY_REQUESTS');
      this.lastAuthenticatedAt = new Date().toISOString();
      const controller = new AbortController();
      if (response.destroyed) return;
      response.once('close', () => controller.abort());
      const result = await partnerTools.handle(request, identity, () =>
        this.authenticate(token).catch(() => { throw new ExternalPartnerToolError(401, 'STUDIO_MCP_UNAUTHORIZED'); }), controller.signal);
      response.setHeader('Cache-Control', 'no-store');
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(result));
    } catch (cause) {
      if (!response.headersSent && cause instanceof ExternalPartnerToolError) reject(response, cause.status, cause.message);
      else if (!response.headersSent) reject(response, 500, 'STUDIO_MCP_REQUEST_FAILED');
      else response.end();
    } finally { this.active -= 1; }
  }

  private consume(key: string, maximum: number) {
    const now = Date.now();
    for (const [id, window] of this.windows) if (now - window.start >= 60_000) this.windows.delete(id);
    const window = this.windows.get(key) ?? { start: now, count: 0 };
    window.count += 1;
    this.windows.set(key, window);
    return window.count <= maximum;
  }
}

function bearer(value: string) { return /^Bearer (asterium_[A-Za-z0-9_-]{43})$/.exec(value)?.[1] ?? ''; }
function reject(response: ServerResponse, status: number, code: string) {
  response.setHeader('Cache-Control', 'no-store');
  if (status === 429) response.setHeader('Retry-After', '60');
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ error: code }));
}
