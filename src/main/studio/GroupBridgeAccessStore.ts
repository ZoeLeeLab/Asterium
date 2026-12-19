import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { groupBridgeConfigurationSchema, type GroupBridgeConfiguration, type GroupBridgeConnection, type GroupBridgeScope } from '../../shared/groupBridge';
import { AtomicJsonStore } from '../storage/AtomicJsonStore';

type StoredConnection = GroupBridgeConnection & { keyHash: string };
interface AccessFile { version: 1; configuration: GroupBridgeConfiguration; connections: StoredConnection[] }
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function validateGroupBridgeConfiguration(value: unknown, allowEphemeral = false) {
  const config = groupBridgeConfigurationSchema.parse(value);
  if ((!allowEphemeral && config.port < 1024) || (config.port > 0 && config.port < 1024)) throw new Error('GROUP_BRIDGE_PORT_INVALID');
  if (config.publicOrigin) {
    const url = new URL(config.publicOrigin);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.ts.net') || url.origin !== config.publicOrigin || url.username || url.password) throw new Error('GROUP_BRIDGE_PRIVATE_ORIGIN_REQUIRED');
  }
  return config;
}

export class GroupBridgeAccessStore {
  private readonly storage: AtomicJsonStore<AccessFile>;
  private value?: AccessFile;
  constructor(file: string | (() => string), defaultPort = 17371, private readonly allowEphemeral = false) {
    this.storage = new AtomicJsonStore({ filePath: file, empty: () => ({ version: 1, configuration: { enabled: false, port: defaultPort, publicOrigin: '' }, connections: [] }),
      decode: raw => {
        const value = raw as AccessFile;
        if (value?.version !== 1 || !Array.isArray(value.connections)) throw new Error('GROUP_BRIDGE_ACCESS_INVALID');
        validateGroupBridgeConfiguration(value.configuration, allowEphemeral);
        if (value.connections.some(c => !c || typeof c.connectionId !== 'string' || typeof c.partnerId !== 'string' || !Number.isSafeInteger(c.revision) || c.revision < 1 || typeof c.enabled !== 'boolean' || typeof c.revoked !== 'boolean' || !/^[a-f0-9]{64}$/.test(c.keyHash) || !Array.isArray(c.scopes) || c.scopes.some(s => typeof s.roomId !== 'string' || !Number.isSafeInteger(s.membershipGeneration) || s.membershipGeneration < 1 || !Number.isSafeInteger(s.afterSeq) || s.afterSeq < 0))) throw new Error('GROUP_BRIDGE_ACCESS_INVALID');
        return value;
      } });
  }
  async initialize() { this.value = await this.storage.read(); }
  snapshot() { if (!this.value) throw new Error('GROUP_BRIDGE_NOT_READY'); return { configuration: { ...this.value.configuration }, connections: this.value.connections.map(c => ({ connectionId: c.connectionId, partnerId: c.partnerId, revision: c.revision, enabled: c.enabled, revoked: c.revoked, scopes: c.scopes.map(scope => ({ ...scope })) })) }; }
  // Keep the room reserved while stopped or revoked, until the user removes its scope.
  owns(roomId: string, partnerId: string) { return this.value?.connections.some(c => c.partnerId === partnerId && c.scopes.some(s => s.roomId === roomId)) ?? false; }
  connection(id: string) { return this.snapshot().connections.find(c => c.connectionId === id); }
  authenticate(id: string, key: string) {
    const value = this.value;
    const connection = value?.connections.find(c => c.connectionId === id);
    if (!value?.configuration.enabled || !connection?.enabled || connection.revoked || !/^group_[A-Za-z0-9_-]{43}$/.test(key) || !timingSafeEqual(Buffer.from(connection.keyHash, 'hex'), Buffer.from(hash(key), 'hex'))) throw new Error('GROUP_BRIDGE_UNAUTHORIZED');
    return this.connection(id)!;
  }
  private mutate<T>(operation: (file: AccessFile) => T) {
    return this.storage.runExclusive(async () => {
      const file = await this.storage.readNow();
      const result = operation(file);
      await this.storage.writeNow(file); this.value = file; return result;
    });
  }
  configure(value: GroupBridgeConfiguration) { return this.mutate(file => { file.configuration = validateGroupBridgeConfiguration(value, this.allowEphemeral); }); }
  create(partnerId: string, scopes: GroupBridgeScope[]) {
    return this.mutate(file => {
      this.assertUnique(file, partnerId, scopes);
      const key = `group_${randomBytes(32).toString('base64url')}`, connectionId = randomUUID();
      file.connections.push({ connectionId, partnerId, revision: 1, enabled: true, revoked: false, scopes, keyHash: hash(key) });
      return { connectionId, key };
    });
  }
  update(id: string, scopes: GroupBridgeScope[], enabled: boolean) {
    return this.mutate(file => {
      const c = file.connections.find(item => item.connectionId === id && (!item.revoked || (!enabled && !scopes.length)));
      if (!c) throw new Error('GROUP_BRIDGE_CONNECTION_NOT_FOUND');
      if (enabled) this.assertUnique(file, c.partnerId, scopes, id);
      c.scopes = scopes; c.enabled = enabled; c.revision++;
    });
  }
  reset(id: string) {
    return this.mutate(file => {
      const c = file.connections.find(item => item.connectionId === id && !item.revoked);
      if (!c) throw new Error('GROUP_BRIDGE_CONNECTION_NOT_FOUND');
      const key = `group_${randomBytes(32).toString('base64url')}`;
      c.keyHash = hash(key); c.revision++; return { connectionId: id, key };
    });
  }
  revoke(id: string) { return this.mutate(file => { const c = file.connections.find(item => item.connectionId === id); if (!c) throw new Error('GROUP_BRIDGE_CONNECTION_NOT_FOUND'); c.revoked = true; c.enabled = false; c.revision++; }); }
  private assertUnique(file: AccessFile, partnerId: string, scopes: GroupBridgeScope[], except?: string) {
    if (file.connections.some(c => c.connectionId !== except && c.partnerId === partnerId && c.enabled && !c.revoked && c.scopes.some(s => scopes.some(other => other.roomId === s.roomId)))) throw new Error('GROUP_BRIDGE_DUPLICATE_ROOM');
  }
}
