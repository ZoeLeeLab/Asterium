import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runAutoTest, autoTestOutput, createTestHttpServer, createTestViteServer, spawnTestProcess } from './helpers/autoTest.mjs';

// Official CLI and stored history, synthetic local Responses service only.
await runAutoTest(async () => {
  const executable = process.env.ASTERIUM_CODEX_EXE;
  if (!executable) throw Error('Set ASTERIUM_CODEX_EXE to the official CLI under test.');
  const output = autoTestOutput(), home = path.join(output, 'empty-home'), cwd = path.join(output, 'workspace');
  await fs.mkdir(home, { recursive: true }); await fs.mkdir(cwd, { recursive: true });
  const requests = [];
  const server = createTestHttpServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString()); requests.push(data);
    const id = 'msg_fixture_' + requests.length, responseId = 'resp_fixture_' + requests.length, text = 'SYNTHETIC_REPLY_' + requests.length;
    const item = { type: 'message', role: 'assistant', id, status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
    const events = [
      { type: 'response.created', response: { id: responseId, model: 'fixture-model', status: 'in_progress', output: [] } },
      { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
      { type: 'response.output_text.delta', item_id: id, output_index: 0, content_index: 0, delta: text },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: { id: responseId, model: 'fixture-model', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } },
    ];
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(events.map(event => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n').join(''));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const loader = await createTestViteServer({ configFile: 'vite.renderer.config.ts',
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  const { CodexAppServerClient } = await loader.ssrLoadModule(path.resolve('src/main/adapters/codexAppServerProtocol.ts'));
  const { forkCodexForRegeneration } = await loader.ssrLoadModule(path.resolve('src/main/adapters/CodexRegenerationNative.ts'));
  const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'COMSPEC'].flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
  Object.assign(env, { CODEX_HOME: home, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, NO_PROXY: '127.0.0.1,localhost' });
  const config = ['-c', 'model_provider="asterium_fixture"', '-c', 'model="fixture-model"', '-c',
    `model_providers.asterium_fixture={name="Synthetic local model",base_url="http://127.0.0.1:${server.address().port}/v1",wire_api="responses",requires_openai_auth=false,supports_websockets=false,request_max_retries=0,stream_max_retries=0}`,
    '-c', 'developer_instructions="ASTERIUM_PERSISTENT_CONFIG_FIXTURE"',
    '-c', 'project_doc_max_bytes=0', '-c', 'analytics.enabled=false', '-c', 'feedback.enabled=false'];
  const create = () => new CodexAppServerClient(executable, cwd, (exe, args, options) => spawnTestProcess(exe, [...config, ...args], { ...options, env }));
  let client;
  const turn = async (threadId, text, existing) => {
    const native = existing ?? create(); await native.start();
    let finish, timer;
    try {
      if (!existing) await native.request('thread/resume', { threadId, cwd });
      const completed = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('Synthetic turn timed out')), 20_000);
        finish = native.onMessage(event => { if (event.method === 'turn/completed' && event.params.threadId === threadId) { clearTimeout(timer); resolve(event.params.turn); } });
      });
      await native.request('turn/start', { threadId, cwd, input: Array.isArray(text) ? text : [{ type: 'text', text }], approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly' } });
      const result = await completed; assert.equal(result.status, 'completed'); return result.id;
    } finally { clearTimeout(timer); finish?.(); await native.close(); }
  };
  try {
    client = create(); await client.start();
    const created = await client.request('thread/start', { cwd, developerInstructions: 'ASTERIUM_NATIVE_CONTEXT_FIXTURE', approvalPolicy: 'never', sandbox: 'read-only' });
    const threadId = created.thread.id;
    const first = await turn(threadId, 'SYNTHETIC_FIRST', client), second = await turn(threadId, 'SYNTHETIC_SECOND');
    const count = requests.length;
    const fork = await forkCodexForRegeneration({ executable, cwd, workspaceRoots: [cwd], threadId, turnId: second }, create);
    assert.notEqual(fork.threadId, threadId); assert.equal(requests.length, count);
    assert(fork.input.some(item => item.type === 'text' && item.text.includes('SYNTHETIC_SECOND')));
    const firstFork = await forkCodexForRegeneration({ executable, cwd, workspaceRoots: [cwd], threadId: fork.threadId, turnId: first }, create);
    assert.notEqual(firstFork.threadId, fork.threadId); assert.equal(requests.length, count);
    await turn(fork.threadId, fork.input);
    const regeneratedRequest = JSON.stringify(requests.at(-1));
    assert(regeneratedRequest.includes('SYNTHETIC_FIRST') && regeneratedRequest.includes('SYNTHETIC_REPLY_1'));
    assert(regeneratedRequest.includes('SYNTHETIC_SECOND') && !regeneratedRequest.includes('SYNTHETIC_REPLY_2'));
    assert(regeneratedRequest.includes('ASTERIUM_NATIVE_CONTEXT_FIXTURE'));
    await turn(firstFork.threadId, firstFork.input);
    const firstRequest = JSON.stringify(requests.at(-1));
    assert(firstRequest.includes('SYNTHETIC_FIRST') && firstRequest.includes('ASTERIUM_PERSISTENT_CONFIG_FIXTURE'));
    assert(!firstRequest.includes('SYNTHETIC_SECOND') && !firstRequest.includes('SYNTHETIC_REPLY_1'));
    client = create(); await client.start();
    const original = await client.request('thread/read', { threadId, includeTurns: true });
    assert.equal(original.thread.turns.length, 2);
    const result = { officialCli: executable, syntheticModelRequests: requests.length, nativeForkRequestsUsedModel: false, nativeHistoryPreserved: true, regeneratedWithNativeContext: true,
      latestAndFirstTurnForked: true, firstTurnCurrentConfigurationLoaded: true,
      firstTurnSessionOnlyInstructionsRetained: firstRequest.includes('ASTERIUM_NATIVE_CONTEXT_FIXTURE'),
      sourceTurns: original.thread.turns.map(item => item.id), realAccount: false, output };
    await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result));
  } finally {
    await fs.writeFile(path.join(output, 'synthetic-requests.json'), JSON.stringify(requests, null, 2));
    await client?.close(); await loader.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
});
