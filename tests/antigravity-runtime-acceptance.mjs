import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { autoTestEvidence, createTestViteServer, runAutoTest } from './helpers/autoTest.mjs';

// Opt-in only: an explicitly selected official CLI and independent test login.
await runAutoTest(async () => {
  const executable = process.env.ASTERIUM_TEST_AGY_EXECUTABLE;
  const cwd = process.env.ASTERIUM_TEST_AGY_WORKSPACE;
  const data = process.env.ASTERIUM_TEST_AGY_DATA;
  if (![executable, cwd, data].every(value => value && path.isAbsolute(value))) throw Error('EXPLICIT_ANTIGRAVITY_TEST_CONNECTION_REQUIRED');
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  const { AntigravityAdapter } = await server.ssrLoadModule(path.resolve('src/main/adapters/AntigravityAdapter.ts'));
  const { AntigravityModelService } = await server.ssrLoadModule(path.resolve('src/main/runtime/AntigravityModelService.ts'));
  const { AGENT_PROTOCOL_VERSION } = await server.ssrLoadModule(path.resolve('src/shared/agentProtocol.ts'));
  const models = new AntigravityModelService();
  const adapter = new AntigravityAdapter(executable, cwd, data, process.env.ASTERIUM_TEST_AGY_PROXY);
  const result = { status: 'failed', realApiCalled: false, counts: {}, modelConfirmed: false, replyMatchesExpected: false };
  try {
    const catalog = await models.list(executable, cwd, data, process.env.ASTERIUM_TEST_AGY_PROXY);
    const selected = catalog.models.find(item => /-low$/.test(item.model))?.model ?? catalog.currentModel;
    assert.ok(selected, 'official CLI must report a model');
    result.model = selected;
    let reply = '';
    const command = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'synthetic-runtime-command',
      partnerId: 'synthetic-antigravity', conversationId: 'synthetic-runtime-chat', connectionSource: 'local_cli', clientMessageId: 'synthetic-runtime-message',
      content: { type: 'text', text: '这是一条接入验收消息。计算 17×23，只回复计算结果，不调用任何工具。' },
      execution: { permissionMode: 'read_only', planMode: 'default', antigravityModel: { model: selected } } };
    for await (const event of adapter.sendMessage(command)) {
      result.counts[event.type] = (result.counts[event.type] ?? 0) + 1;
      if (event.type === 'message.accepted') result.realApiCalled = true;
      if (event.type === 'session.bound' && event.model === selected) result.modelConfirmed = true;
      if (event.type === 'extension.event' && event.name === 'model_observed' && event.payload?.model === selected) result.modelConfirmed = true;
      if (event.type === 'text.delta') reply += event.text;
      if (event.type === 'run.failed') result.errorCode = event.error.code;
    }
    result.replyMatchesExpected = /^391[。.!！\s]*$/.test(reply.trim());
    assert.ok(result.counts['run.completed'] === 1 && result.modelConfirmed && result.replyMatchesExpected, 'official model and text response must be confirmed');
    result.status = 'passed';
  } finally {
    models.dispose(); await adapter.dispose();
    const evidence = autoTestEvidence('antigravity-runtime');
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, evidence }));
  }
});
