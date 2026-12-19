import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AntigravitySessionList } from '../../shared/antigravitySessions';
import { AntigravityAcpClient, record } from '../adapters/AntigravityAcpClient';

const sameDirectory = (left: string, right: string) => {
  try {
    if (left.startsWith('file:')) left = fileURLToPath(left);
    else if (process.platform === 'win32' && /^\/[a-z]:\//i.test(left)) left = fileURLToPath(`file://${left}`);
  } catch { return false; }
  if (!path.isAbsolute(left) || !path.isAbsolute(right)) return false;
  const normalize = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  return normalize(left) === normalize(right);
};

function sessionDirectory(value: string) {
  try {
    if (value.startsWith('file:')) value = fileURLToPath(value);
    else if (process.platform === 'win32' && /^\/[a-z]:\//i.test(value)) value = fileURLToPath(`file://${value}`);
    return path.isAbsolute(value) ? path.resolve(value) : undefined;
  } catch { return undefined; }
}

/** Public ACP metadata only, with an independent connection and authorized cwd. */
export class AntigravitySessionService {
  private readonly clients = new Set<AntigravityAcpClient>();
  private disposed = false;
  async list(executable: string, cwd: string, proxy?: string, cursor?: string, dataDirectory?: string): Promise<AntigravitySessionList> {
    const result = await this.read(executable, cwd, cwd, proxy, cursor, dataDirectory);
    return { ...result, sessions: result.sessions.map(({ cwd: _cwd, ...session }) => { void _cwd; return session; }) };
  }
  /** Explicit user-requested discovery; does not load, create, prompt or grant a session. */
  async discover(executable: string, launchDirectory: string, proxy?: string, cursor?: string) {
    return this.read(executable, launchDirectory, undefined, proxy, cursor);
  }
  private async read(executable: string, launchDirectory: string, filterDirectory?: string, proxy?: string, cursor?: string, dataDirectory?: string) {
    if (this.disposed) throw new Error('ANTIGRAVITY_ACP_CLOSED');
    if (this.clients.size >= 4) throw new Error('ANTIGRAVITY_SESSION_LIST_BUSY');
    const client = new AntigravityAcpClient(executable, launchDirectory, dataDirectory, proxy);
    this.clients.add(client);
    try {
      const init = await client.request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'Asterium', version: '1.0.0' } });
      if (init.protocolVersion !== 1 || !/antigravity/i.test(String(record(init.agentInfo)?.name))
        || !record(record(record(init.agentCapabilities)?.sessionCapabilities)?.list)) throw new Error('ANTIGRAVITY_SESSION_LIST_UNAVAILABLE');
      const result = await client.request('session/list', { ...(filterDirectory ? { cwd: filterDirectory } : {}), ...(cursor ? { cursor } : {}) }, 60_000);
      const seen = new Set<string>();
      const sessions = (Array.isArray(result.sessions) ? result.sessions : []).slice(0, 500).flatMap(value => {
        const session = record(value);
        // The installed server may ignore cwd filtering: do not expose or bind other roots.
        if (typeof session?.sessionId !== 'string' || !session.sessionId || session.sessionId.length > 300 || seen.has(session.sessionId)
          || typeof session.cwd !== 'string' || (filterDirectory && !sameDirectory(session.cwd, filterDirectory))) return [];
        const cwd = sessionDirectory(session.cwd);
        if (!cwd) return [];
        seen.add(session.sessionId);
        return [{ sessionId: session.sessionId, cwd, title: typeof session.title === 'string' ? session.title.slice(0, 200) : 'Antigravity 会话',
          ...(typeof session.updatedAt === 'string' ? { updatedAt: session.updatedAt.slice(0, 64) } : {}) }];
      });
      return { sessions, ...(typeof result.nextCursor === 'string' && result.nextCursor.length <= 2048 ? { nextCursor: result.nextCursor } : {}) };
    } finally { client.close(); this.clients.delete(client); }
  }
  async assertSession(executable: string, cwd: string, sessionId: string, proxy?: string) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 10; page++) {
      const list = await this.list(executable, cwd, proxy, cursor);
      if (list.sessions.some(session => session.sessionId === sessionId)) return;
      if (!list.nextCursor || seen.has(list.nextCursor)) break;
      seen.add(list.nextCursor); cursor = list.nextCursor;
    }
    throw new Error('ANTIGRAVITY_SESSION_WORKSPACE_MISMATCH');
  }
  dispose() { this.disposed = true; for (const client of this.clients) client.close(); this.clients.clear(); }
}
