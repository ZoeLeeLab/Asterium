// Synthetic stdio MCP server. No filesystem, credentials, network or command execution.
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
const pending = new Map(); let nextId = 0;
let supportsForm = false;
const trace = value => { if (process.argv[2]) appendFileSync(process.argv[2], JSON.stringify(value) + '\n'); };
lines.on('close', () => process.exit(0));
lines.on('line', line => {
  const message = JSON.parse(line);
  if (pending.has(message.id) && !message.method) { const resolve = pending.get(message.id); pending.delete(message.id); trace({ type: 'form-response', action: message.result?.action, errorCode: message.error?.code }); resolve(message.result ?? { action: 'cancel' }); return; }
  if (message.id === undefined) return;
  if (message.method === 'initialize') {
    const capability = message.params.capabilities?.elicitation;
    supportsForm = Boolean(capability && typeof capability === 'object' && (capability.form || !capability.url));
    trace({ type: 'initialized', supportsForm });
    return send({ id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'synthetic-native-form', version: '1.0.0' } } });
  }
  if (message.method === 'ping') return send({ id: message.id, result: {} });
  if (message.method === 'tools/list') return send({ id: message.id, result: { tools: [{ name: 'synthetic_choose_strategy', description: 'Ask the user to choose a harmless synthetic strategy using an MCP form.', inputSchema: { type: 'object', properties: {} } }] } });
  if (message.method === 'tools/call' && message.params.name === 'synthetic_choose_strategy') {
    trace({ type: 'tool-called', supportsForm });
    if (!supportsForm) return send({ id: message.id, result: { isError: true, content: [{ type: 'text', text: 'CLIENT_ELICITATION_UNAVAILABLE' }] } });
    const id = `synthetic-form-${++nextId}`;
    const timer = setTimeout(() => { const resolve = pending.get(id); pending.delete(id); resolve?.({ action: 'cancel' }); }, 120000);
    const promise = new Promise(resolve => pending.set(id, resolve));
    send({ id, method: 'elicitation/create', params: { mode: 'form', message: '请选择合成策略（仅用于独立验收）', requestedSchema: { type: 'object', properties: { strategy: { type: 'string', title: '合成策略', enum: ['small', 'large'], default: 'small' } }, required: ['strategy'] } } });
    void promise.then(result => { clearTimeout(timer); send({ id: message.id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } }); });
    return;
  }
  send({ id: message.id, error: { code: -32601, message: 'Method unavailable' } });
});
