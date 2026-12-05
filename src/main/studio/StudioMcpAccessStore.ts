import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isStudioMcpCredentialToken, STUDIO_MCP_DEFAULT_PORT, type StudioMcpConfiguration, type StudioMcpCredential } from '../../shared/studioMcp';
import { AtomicJsonStore, type AtomicJsonStorePath } from '../storage/AtomicJsonStore';

interface AccessFile {
  version: 1;
  configuration: StudioMcpConfiguration;
  credentials: Array<StudioMcpCredential & { tokenHash: string }>;
}

export class StudioMcpAccessStore {
  private readonly storage: AtomicJsonStore<AccessFile>;
  private readonly listeners = new Set<() => void>();

  constructor(filePath: AtomicJsonStorePath, defaultPort = STUDIO_MCP_DEFAULT_PORT, private readonly allowEphemeralPort = false) {
    this.storage = new AtomicJsonStore<AccessFile>({
      filePath,
      empty: () => ({ version: 1, configuration: { enabled: false, port: defaultPort, publicOrigin: '' }, credentials: [] }),
      decode(value) {
        if (!record(value) || value.version !== 1 || !record(value.configuration) || !Array.isArray(value.credentials)) throw new Error('STUDIO_MCP_ACCESS_INVALID');
        validateConfiguration(value.configuration as unknown as StudioMcpConfiguration, allowEphemeralPort);
        if (!value.credentials.every((item) => record(item) && typeof item.credentialId === 'string' && typeof item.partnerId === 'string'
          && typeof item.createdAt === 'string' && (item.revokedAt === undefined || typeof item.revokedAt === 'string')
          && (item.singleChat === undefined || (record(item.singleChat) && validBindingId(item.singleChat.conversationId) && validBindingId(item.singleChat.threadId)))
          && typeof item.tokenHash === 'string' && /^[a-f0-9]{64}$/.test(item.tokenHash))) throw new Error('STUDIO_MCP_ACCESS_INVALID');
        return value as unknown as AccessFile;
      },
    });
  }

  async snapshot() {
    const state = await this.storage.read();
    return { configuration: { ...state.configuration }, credentials: state.credentials.map(publicCredential) };
  }

  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }

  configure(configuration: StudioMcpConfiguration) {
    this.validate(configuration);
    return this.storage.runExclusive(async () => {
      const state = await this.storage.readNow();
      state.configuration = { enabled: configuration.enabled, port: configuration.port, publicOrigin: configuration.publicOrigin, ...(configuration.automationManagementEnabled === undefined ? {} : { automationManagementEnabled: configuration.automationManagementEnabled }) };
      await this.storage.writeNow(state);
    }).then(() => { for (const listener of this.listeners) listener(); });
  }

  validate(configuration: StudioMcpConfiguration) { validateConfiguration(configuration, this.allowEphemeralPort); }

  issue(partnerId: string, singleChat?: StudioMcpCredential['singleChat']) {
    if (!partnerId.trim()) throw new Error('STUDIO_MCP_PARTNER_REQUIRED');
    return this.storage.runExclusive(async () => {
      const state = await this.storage.readNow();
      const token = `asterium_${randomBytes(32).toString('base64url')}`;
      const credential = { credentialId: randomUUID(), partnerId, createdAt: new Date().toISOString(), tokenHash: hash(token), ...(singleChat ? { singleChat } : {}) };
      state.credentials.push(credential);
      await this.storage.writeNow(state);
      return { credential: publicCredential(credential), token };
    });
  }

  revoke(credentialId: string) {
    return this.storage.runExclusive(async () => {
      const state = await this.storage.readNow();
      const credential = state.credentials.find((item) => item.credentialId === credentialId);
      if (!credential) throw new Error('STUDIO_MCP_CREDENTIAL_NOT_FOUND');
      credential.revokedAt ??= new Date().toISOString();
      await this.storage.writeNow(state);
    }).then(() => { for (const listener of this.listeners) listener(); });
  }

  async authenticate(token: string) {
    if (!isStudioMcpCredentialToken(token)) throw new Error('STUDIO_MCP_UNAUTHORIZED');
    const state = await this.storage.read();
    if (!state.configuration.enabled) throw new Error('STUDIO_MCP_DISABLED');
    const candidate = Buffer.from(hash(token), 'hex');
    const credential = state.credentials.find((item) => timingSafeEqual(candidate, Buffer.from(item.tokenHash, 'hex')));
    if (!credential || credential.revokedAt) throw new Error('STUDIO_MCP_UNAUTHORIZED');
    return publicCredential(credential);
  }
}

export function validateConfiguration(value: StudioMcpConfiguration, allowEphemeralPort = false) {
  if (value.automationManagementEnabled !== undefined && typeof value.automationManagementEnabled !== 'boolean') throw new Error('STUDIO_MCP_CONFIGURATION_INVALID');
  if (typeof value.enabled !== 'boolean' || !Number.isSafeInteger(value.port) || (!(allowEphemeralPort && value.port === 0) && value.port < 1024) || value.port > 65535 || typeof value.publicOrigin !== 'string') throw new Error('STUDIO_MCP_CONFIGURATION_INVALID');
  if (!value.publicOrigin) return;
  let origin: URL;
  try { origin = new URL(value.publicOrigin); } catch { throw new Error('STUDIO_MCP_PRIVATE_ORIGIN_REQUIRED'); }
  if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.ts.net') || origin.port || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash || origin.origin !== value.publicOrigin) throw new Error('STUDIO_MCP_PRIVATE_ORIGIN_REQUIRED');
}

function publicCredential({ credentialId, partnerId, createdAt, revokedAt, singleChat }: StudioMcpCredential): StudioMcpCredential {
  return { credentialId, partnerId, createdAt, ...(revokedAt ? { revokedAt } : {}), ...(singleChat ? { singleChat: { ...singleChat } } : {}) };
}

function validBindingId(value: unknown) { return typeof value === 'string' && value.length > 0 && value.length <= 512; }

function hash(value: string) { return createHash('sha256').update(value).digest('hex'); }
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
