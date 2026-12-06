import type { AntigravityModelCatalog } from '../../shared/antigravityModels';
import { AntigravityAcpClient } from '../adapters/AntigravityAcpClient';
import { antigravityModelCatalog } from '../adapters/antigravityModels';

/** Metadata queries never prompt the model or attach to an active conversation. */
export class AntigravityModelService {
  private readonly clients = new Set<AntigravityAcpClient>();
  private readonly pending = new Map<string, Promise<AntigravityModelCatalog>>();
  private disposed = false;
  private readonly cache = new Map<string, { expires: number; catalog: AntigravityModelCatalog }>();

  list(executable: string, cwd: string, dataDirectory?: string, proxy?: string) {
    if (this.disposed) return Promise.reject(new Error('ANTIGRAVITY_ACP_CLOSED'));
    const key = JSON.stringify([executable, cwd, dataDirectory, proxy]);
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return Promise.resolve(structuredClone(cached.catalog));
    const existing = this.pending.get(key);
    if (existing) return existing;
    const work = this.query(executable, cwd, dataDirectory, proxy).then(catalog => {
      if (this.cache.size >= 32) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { expires: Date.now() + 5 * 60_000, catalog: structuredClone(catalog) });
      return catalog;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, work);
    return work;
  }

  private async query(executable: string, cwd: string, dataDirectory?: string, proxy?: string) {
    const client = new AntigravityAcpClient(executable, cwd, dataDirectory, proxy);
    this.clients.add(client);
    try {
      const init = await client.request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'Asterium', version: '1.0.0' } });
      if (init.protocolVersion !== 1) throw new Error('ANTIGRAVITY_ACP_INVALID');
      return antigravityModelCatalog(await client.request('session/new', { cwd, mcpServers: [] }));
    } finally {
      client.close();
      this.clients.delete(client);
    }
  }

  dispose() {
    this.disposed = true;
    this.cache.clear();
    for (const client of this.clients) client.close();
    this.clients.clear();
  }
}
