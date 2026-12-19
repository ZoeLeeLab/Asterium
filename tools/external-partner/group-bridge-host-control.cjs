/* Importable host lifecycle adapter. No shell execution or model credentials. */
'use strict';

// Reuses the host's existing connector configuration/state and native queue.
// Authentication failures stop; only an authenticated user action starts again.
class GroupBridgeHostControl {
  constructor({ createConnector, connectionId }) {
    this.connectionId = connectionId;
    this.createConnector = createConnector;
    this.state = 'stopped'; this.running = null; this.controller = null;
  }
  status() { return { version: 1, connectionId: this.connectionId, state: this.state }; }
  start() {
    if (this.running) return this.status();
    this.state = 'starting';
    const controller = this.controller = new AbortController();
    const onStatus = state => { if (this.controller === controller && ['connected', 'disconnected', 'unauthorized', 'unknown', 'stopped'].includes(state)) this.state = state; };
    this.running = Promise.resolve().then(() => this.createConnector({ onStatus }).run(controller.signal)).catch(error => {
      this.state = error?.message === 'GROUP_BRIDGE_UNAUTHORIZED' ? 'unauthorized' : 'stopped';
    }).finally(() => { if (this.controller === controller) { this.running = null; if (this.state !== 'unauthorized') this.state = 'stopped'; } });
    return this.status();
  }
  async handle({ authenticated, method, body, connectionId }) {
    if (authenticated !== true) return { status: 401, body: { error: 'GROUP_BRIDGE_HOST_UNAUTHORIZED' } };
    if (connectionId !== this.connectionId || method === 'POST' && body?.connectionId !== this.connectionId) return { status: 409, body: { error: 'GROUP_BRIDGE_HOST_CONNECTION_MISMATCH' } };
    if (method === 'GET') return { status: 200, body: this.status() };
    if (method !== 'POST' || !body || body.action !== 'reconnect' || Object.keys(body).some(k => !['action', 'connectionId'].includes(k))) return { status: 400, body: { error: 'GROUP_BRIDGE_HOST_INVALID_INPUT' } };
    // An already running loop is untouched: never abort an active native turn
    // just because the user clicked reconnect twice.
    return { status: 200, body: this.start() };
  }
  async close() { this.controller?.abort(); await this.running; }
}
module.exports = { GroupBridgeHostControl };
