/* eslint-disable @typescript-eslint/no-require-imports -- Importable host integration, no shell execution. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Mount ONLY behind the host's existing authenticated, Origin-checked Web API.
// The caller passes authentication from its session middleware, never from JSON.
class PartnerToolsHost {
  constructor({ configFile, fileRoot, registerTools, unregisterTools }) {
    if (!path.isAbsolute(configFile) || !path.isAbsolute(fileRoot)) throw new Error('PARTNER_TOOLS_HOST_PATH_REQUIRED');
    this.file = configFile; this.root = fileRoot;
    this.registerTools = registerTools; this.unregisterTools = unregisterTools;
    this.serial = Promise.resolve();
  }
  async read() {
    try { return JSON.parse(await fs.readFile(this.file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return undefined; throw new Error('PARTNER_TOOLS_HOST_STORE_INVALID', { cause: error }); }
  }
  async status() {
    const saved = await this.read();
    const root = await fs.stat(this.root).catch(() => undefined);
    return { version: 1, pairingSupported: true, fileRootConfigured: Boolean(root?.isDirectory()),
      ...(saved ? { pairingId: saved.pairingId, requiresToolReload: Boolean(saved.requiresToolReload) } : {}) };
  }
  async write(value) {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try { await fs.writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' }); await fs.rename(tmp, this.file); }
    finally { await fs.rm(tmp, { force: true }); }
  }
  handle(request) {
    const pending = this.serial.then(() => this.perform(request));
    this.serial = pending.then(() => undefined, () => undefined);
    return pending;
  }
  async perform({ method, authenticated, body, pairingId }) {
    if (authenticated !== true) return { status: 401, body: { error: 'PARTNER_TOOLS_HOST_UNAUTHORIZED' } };
    if (method === 'GET') return { status: 200, body: await this.status() };
    const old = await this.read();
    if (method === 'DELETE') {
      if (!old || old.pairingId === pairingId) {
        if (old && this.unregisterTools) await this.unregisterTools('asterium-partner-tools');
        await fs.rm(this.file, { force: true });
        return { status: 200, body: await this.status() };
      }
      return { status: 409, body: { error: 'PARTNER_TOOLS_HOST_ALREADY_PAIRED' } };
    }
    if (method !== 'POST' || !body || Object.keys(body).some(k => !['version', 'pairingId', 'origin', 'token'].includes(k))
      || body.version !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.pairingId ?? '')
      || typeof body.origin !== 'string' || body.origin.length > 500 || !/^asterium_[A-Za-z0-9_-]{43}$/.test(body.token ?? '')) return { status: 400, body: { error: 'PARTNER_TOOLS_HOST_INVALID_INPUT' } };
    let url;
    try { url = new URL(body.origin); } catch { return { status: 400, body: { error: 'PARTNER_TOOLS_HOST_INVALID_INPUT' } }; }
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.ts.net') || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash || url.origin !== body.origin) return { status: 400, body: { error: 'PARTNER_TOOLS_HOST_INVALID_INPUT' } };
    if (old && old.pairingId !== body.pairingId) return { status: 409, body: { error: 'PARTNER_TOOLS_HOST_ALREADY_PAIRED' } };
    if (!this.registerTools || !(await this.status()).fileRootConfigured) return { status: 503, body: { error: 'PARTNER_TOOLS_HOST_NOT_READY' } };
    const next = { version: 1, pairingId: body.pairingId, origin: body.origin, token: body.token, fileRoot: this.root, requiresToolReload: true };
    await this.write(next);
    try {
      const result = await this.registerTools('asterium-partner-tools', { command: process.execPath, args: [path.join(__dirname, 'asterium-partner-tools.cjs')], env: { ASTERIUM_PARTNER_TOOLS_CONFIG: this.file } });
      next.requiresToolReload = result?.requiresToolReload !== false;
      await this.write(next);
      return { status: 200, body: await this.status() };
    } catch {
      // Do not report the host's raw error: it can include local paths/secrets.
      // Keep the pending pairing for idempotent retry with the same ID/token.
      return { status: 503, body: { error: 'PARTNER_TOOLS_HOST_REGISTRATION_FAILED' } };
    }
  }
}
module.exports = { PartnerToolsHost };
