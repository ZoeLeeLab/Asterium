import { setTimeout as delay } from 'node:timers/promises';
import type { ExistingThreadConnection } from '../../shared/agentProtocol';
import type { PartnerToolsStatus } from '../../shared/partnerTools';
import { CyberBossBridgeClient } from '../adapters/CyberBossBridgeClient';
import type { CredentialStore } from '../security/CredentialStore';
import type { StudioMcpAccessStore } from '../studio/StudioMcpAccessStore';
import type { StudioMcpHost } from '../studio/StudioMcpHost';
import { AtomicJsonStore, type AtomicJsonStorePath } from '../storage/AtomicJsonStore';

interface Pairing { partnerId: string; serviceUrl: string; credentialId: string; tokenRef: string; state: 'pending' | 'paired'; requiresToolReload?: boolean }
interface Dependencies {
  access: Pick<StudioMcpAccessStore, 'snapshot' | 'issue' | 'revoke'>;
  host: Pick<StudioMcpHost, 'status'>;
  credentials: Pick<CredentialStore, 'get' | 'save' | 'delete'>;
  connection(partnerId: string): ExistingThreadConnection | undefined;
  bind(partnerId: string): Promise<{ conversationId: string; threadId: string }>;
  withAuthority?<T>(operation: () => Promise<T>): Promise<T>;
  client?: (connection: ExistingThreadConnection, secret: string) => Pick<CyberBossBridgeClient, 'partnerToolsPairing' | 'checkSession' | 'groupBridgeControl'>;
}
export class ExternalPartnerPairingService {
  private readonly store: AtomicJsonStore<{ version: 1; pairings: Pairing[] }>;
  private readonly active = new Set<string>();
  constructor(filePath: AtomicJsonStorePath, private readonly deps: Dependencies) {
    this.store = new AtomicJsonStore({ filePath, empty: () => ({ version: 1, pairings: [] }), decode: raw => {
      const value = raw as { version: 1; pairings: Pairing[] };
      if (value?.version !== 1 || !Array.isArray(value.pairings) || value.pairings.some(p => !p || typeof p.partnerId !== 'string' || typeof p.serviceUrl !== 'string' || typeof p.credentialId !== 'string' || typeof p.tokenRef !== 'string' || !['paired', 'pending'].includes(p.state))) throw new Error('PARTNER_TOOLS_PAIRING_STORE_INVALID');
      return value;
    } });
  }
  private connection(partnerId: string) {
    const connection = this.deps.connection(partnerId);
    if (!connection) throw new Error('PARTNER_TOOLS_PAIRING_UNAVAILABLE');
    return connection;
  }
  private authority<T>(operation: () => Promise<T>) { return this.deps.withAuthority ? this.deps.withAuthority(operation) : operation(); }
  private async client(partnerId: string) {
    const connection = this.connection(partnerId);
    const secret = await this.deps.credentials.get(connection.credentialRef);
    if (!secret) throw new Error('PARTNER_TOOLS_PAIRING_UNAVAILABLE');
    return { connection, client: this.deps.client?.(connection, secret) ?? new CyberBossBridgeClient({ serviceUrl: connection.serviceUrl, secret }) };
  }
  async groupBridge(partnerId: string, connectionId: string, action?: 'reconnect') {
    return (await this.client(partnerId)).client.groupBridgeControl(connectionId, action);
  }
  async status(partnerId: string): Promise<PartnerToolsStatus> {
    const record = (await this.store.read()).pairings.find(p => p.partnerId === partnerId);
    if (!record) return { state: 'unpaired' };
    const credential = (await this.deps.access.snapshot()).credentials.find(c => c.credentialId === record.credentialId);
    if (!credential || credential.revokedAt) return { state: 'revoked', credentialId: record.credentialId };
    if (this.deps.connection(partnerId)?.serviceUrl !== record.serviceUrl) return { state: 'pending', credentialId: record.credentialId };
    return { state: record.state, credentialId: record.credentialId, requiresToolReload: record.requiresToolReload };
  }
  private async save(pairing?: Pairing, partnerId = pairing?.partnerId) {
    await this.store.runExclusive(async () => {
      const data = await this.store.readNow();
      data.pairings = data.pairings.filter(p => p.partnerId !== partnerId);
      if (pairing) data.pairings.push(pairing);
      await this.store.writeNow(data);
    });
  }
  async pair(partnerId: string): Promise<PartnerToolsStatus> {
    if (this.active.has(partnerId)) throw new Error('PARTNER_TOOLS_PAIRING_BUSY');
    this.active.add(partnerId);
    try {
      const { configuration, running } = await this.deps.host.status();
      if (!running || !configuration.publicOrigin) throw new Error('PARTNER_TOOLS_SERVICE_REQUIRED');
      for (let attempt = 0; !this.deps.connection(partnerId) && attempt < 12; attempt++) await delay(150);
      const { connection, client } = await this.client(partnerId);
      const capability = await client.partnerToolsPairing();
      if (!capability.fileRootConfigured) throw new Error('PARTNER_TOOLS_HOST_FILE_ROOT_REQUIRED');
      // Saving a new partner also queues its primary-conversation persistence.
      // Wait only during this explicit action; no focus refresh or idle polling.
      let binding: Awaited<ReturnType<Dependencies['bind']>> | undefined;
      for (let attempt = 0; attempt < 12; attempt++) {
        try { binding = await this.deps.bind(partnerId); break; }
        catch (cause) { if (!(cause instanceof Error) || cause.message !== 'PARTNER_TOOLS_BINDING_UNAVAILABLE' || attempt === 11) throw cause; await delay(150); }
      }
      if (!binding || (await client.checkSession()).threadId !== binding.threadId) throw new Error('PARTNER_TOOLS_BINDING_CHANGED');
      let record = (await this.store.read()).pairings.find(p => p.partnerId === partnerId);
      const current = record && (await this.deps.access.snapshot()).credentials.find(c => c.credentialId === record!.credentialId && !c.revokedAt);
      if (record && record.serviceUrl !== connection.serviceUrl) throw new Error('PARTNER_TOOLS_DISCONNECT_REQUIRED');
      let token = record && current ? await this.deps.credentials.get(record.tokenRef) : undefined;
      if (!record || !current || !token) {
        if (capability.pairingId) throw new Error('PARTNER_TOOLS_HOST_ALREADY_PAIRED');
        if (record) await this.deps.credentials.delete(record.tokenRef);
        const issued = await this.authority(() => this.deps.access.issue(partnerId, binding!));
        try { record = { partnerId, serviceUrl: connection.serviceUrl, credentialId: issued.credential.credentialId, tokenRef: await this.deps.credentials.save(issued.token), state: 'pending' }; await this.save(record); }
        catch (cause) { await this.authority(() => this.deps.access.revoke(issued.credential.credentialId)); throw cause; }
        token = issued.token;
      }
      const acknowledgement = await client.partnerToolsPairing({ version: 1, pairingId: record.credentialId, origin: configuration.publicOrigin, token });
      if (acknowledgement.pairingId !== record.credentialId) throw new Error('PARTNER_TOOLS_PAIRING_FAILED');
      // A response for a replaced connection cannot finish the new pairing.
      if (JSON.stringify(this.connection(partnerId)) !== JSON.stringify(connection) || (await this.deps.bind(partnerId)).conversationId !== binding.conversationId) throw new Error('PARTNER_TOOLS_BINDING_CHANGED');
      record = { ...record, state: 'paired', requiresToolReload: acknowledgement.requiresToolReload };
      await this.save(record);
      return this.status(partnerId);
    } finally { this.active.delete(partnerId); }
  }
  async disconnect(partnerId: string): Promise<PartnerToolsStatus> {
    if (this.active.has(partnerId)) throw new Error('PARTNER_TOOLS_PAIRING_BUSY');
    this.active.add(partnerId);
    try {
      const record = (await this.store.read()).pairings.find(p => p.partnerId === partnerId);
      if (!record) return { state: 'unpaired' };
      await this.authority(() => this.deps.access.revoke(record.credentialId));
      try { const { client, connection } = await this.client(partnerId); if (connection.serviceUrl === record.serviceUrl) await client.partnerToolsPairing(undefined, record.credentialId); }
      catch { await this.deps.credentials.delete(record.tokenRef); throw new Error('PARTNER_TOOLS_HOST_CLEANUP_PENDING'); }
      await this.deps.credentials.delete(record.tokenRef); await this.save(undefined, partnerId);
      return { state: 'unpaired' };
    } finally { this.active.delete(partnerId); }
  }
}
