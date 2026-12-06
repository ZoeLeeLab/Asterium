import assert from 'node:assert/strict';
import path from 'node:path';
import { createTestViteServer } from './autoTest.mjs';

/** Create a synthetic official session outside Star's binding store, like a previous CLI chat. */
export async function seedAntigravityExternalSession(executable, cwd, nativeData, proxy) {
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  const { AntigravityAdapter } = await server.ssrLoadModule(path.resolve('src/main/adapters/AntigravityAdapter.ts'));
  const adapter = new AntigravityAdapter(executable, cwd, nativeData, proxy);
  let sessionId, completed = false;
  try {
    for await (const event of adapter.sendMessage({ protocolVersion: 1, type: 'message.send', commandId: 'synthetic-external-command',
      partnerId: 'synthetic-external-partner', conversationId: 'synthetic-external-session', connectionSource: 'local_cli', clientMessageId: 'synthetic-external-message',
      content: { type: 'text', text: '这是合成旧会话。请记住口令“旧桥1357”，只回复“已记住”，不要调用工具。' },
      execution: { permissionMode: 'manual', planMode: 'default' } })) {
      if (event.type === 'session.bound') sessionId = event.sessionId;
      if (event.type === 'run.completed') completed = true;
      if (event.type === 'authorization.requested') await adapter.resolveAuthorization({ ...event, type: 'authorization.resolve', commandId: 'synthetic-external-allow', decision: 'deny' });
    }
    assert.ok(sessionId && completed, 'synthetic official old conversation must complete');
    return sessionId;
  } finally { await adapter.dispose(); await server.close(); }
}
