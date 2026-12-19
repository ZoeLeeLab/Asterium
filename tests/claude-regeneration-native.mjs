import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import Module from 'node:module';
import { randomUUID } from 'node:crypto';
import { build } from 'vite';
import { autoTestOutput, runAutoTest, createTestHttpServer, spawnTestProcess } from './helpers/autoTest.mjs';

// Unmodified official CLI; isolated HOME and synthetic local model only.
await runAutoTest(async () => {
  const cli = process.env.ASTERIUM_CLAUDE_EXE;
  if (!cli) throw Error('Set ASTERIUM_CLAUDE_EXE to the official executable.');
  const output = autoTestOutput(), home = path.join(output, 'home'), cwd = path.join(output, 'workspace'), moved = path.join(output, 'workspace-new');
  await Promise.all([home, cwd, moved].map(p => fs.mkdir(p, { recursive: true })));
  const canary = path.join(cwd, 'fixture.txt'); await fs.writeFile(canary, 'ASTERIUM_NATIVE_HIDDEN_CANARY');
  let activeCwd = cwd;
  async function load(entry) {
    const result = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false,
      lib: { entry, formats: ['cjs'] }, rollupOptions: { external: ['electron', /^node:/] } } });
    const code = (Array.isArray(result) ? result[0] : result).output.find(v => v.type === 'chunk').code;
    const loaded = new Module(path.join(output, path.basename(entry) + '.cjs'));
    const original = loaded.require.bind(loaded);
    loaded.require = name => name === 'electron' ? { app: { isPackaged: false } }
      : name === 'node:child_process' ? { ...original(name), spawn: spawnTestProcess } : original(name);
    loaded._compile(code, loaded.id); return loaded.exports;
  }
  const transport = await load(path.resolve('src/main/adapters/ClaudeCliTransport.ts'));
  const native = await load(path.resolve('src/main/adapters/ClaudeRegenerationNative.ts'));
  const requests = [], errors = [];
  const server = createTestHttpServer(async (req, res) => {
    let raw = ''; for await (const bytes of req) raw += bytes;
    const data = JSON.parse(raw || '{}');
    if (req.url.includes('count_tokens')) { res.writeHead(200); res.end('{"input_tokens":100}'); return; }
    if (!req.url.startsWith('/v1/messages')) { res.writeHead(404); res.end('{}'); return; }
    requests.push(data);
    const prompt = JSON.stringify(data.messages.findLast(message => message.role === 'user')?.content), all = JSON.stringify(data.messages);
    const read = prompt.includes('NATIVE_FIRST') && !all.includes('ASTERIUM_NATIVE_HIDDEN_CANARY');
    const answer = read ? '' : prompt.includes('EDITED_SECOND') ? 'EDITED_REPLY' : prompt.includes('NATIVE_SECOND') ? 'SECOND_REPLY' : 'FIRST_REPLY';
    const content = read ? { type: 'tool_use', id: 'toolu_fixture_' + requests.length, name: 'Read', input: {} } : { type: 'text', text: '' };
    const events = [['message_start', { type: 'message_start', message: { id: 'msg_fixture_' + requests.length, type: 'message', role: 'assistant', model: 'claude-sonnet-4-5', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: content }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: read ? { type: 'input_json_delta', partial_json: JSON.stringify({ file_path: canary }) } : { type: 'text_delta', text: answer } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: read ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }], ['message_stop', { type: 'message_stop' }]];
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(events.map(([name, value]) => `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`).join(''));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const originalEnv = { ...process.env }, env = Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'COMSPEC'].flatMap(k => process.env[k] ? [[k, process.env[k]]] : []));
  Object.assign(env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), APPDATA: home, LOCALAPPDATA: home,
    TEMP: output, TMP: output, ANTHROPIC_API_KEY: 'asterium-synthetic-local-only', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
  for (const k of Object.keys(process.env)) delete process.env[k]; Object.assign(process.env, env);
  const execute = async (prompt, options) => {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000), messages = [];
    try {
      for await (const message of transport.query({ prompt, options: { cwd: activeCwd, pathToClaudeCodeExecutable: cli, abortController: controller,
        settingSources: [], tools: ['Read'], allowedTools: ['Read'], canUseTool: async (_name, input) => ({ behavior: 'allow', updatedInput: input }), ...options } })) messages.push(message);
      const result = messages.findLast(m => m.type === 'result'); assert.equal(result?.is_error, false, JSON.stringify(result)); return result;
    } finally { clearTimeout(timer); }
  };
  try {
    const source = randomUUID(); await execute('NATIVE_FIRST', { sessionId: source }); await execute('NATIVE_SECOND', { resume: source });
    const plan = await native.prepareClaudeRegeneration({ sessionId: source, expectedText: 'NATIVE_SECOND', expectedReply: 'SECOND_REPLY', replacementText: 'EDITED_SECOND' });
    assert(plan.beforeId); const original = await fs.readFile(plan.sessionFilePath), before = requests.length, branch = randomUUID();
    await fs.rename(cwd, path.join(output, 'workspace-renamed')); activeCwd = moved;
    await native.assertClaudeRegenerationUnchanged(plan);
    const result = await execute(plan.prompt, { cwd: moved, resume: source, forkSession: true, sessionId: branch, resumeSessionAt: plan.beforeId, resumeDropsTurn: plan.userId });
    assert.equal(result.session_id, branch); assert.deepEqual(await fs.readFile(plan.sessionFilePath), original);
    const context = JSON.stringify(requests.at(-1));
    for (const value of ['NATIVE_FIRST', 'ASTERIUM_NATIVE_HIDDEN_CANARY', 'EDITED_SECOND']) assert(context.includes(value), value);
    assert(!context.includes('NATIVE_SECOND') && !context.includes('SECOND_REPLY'));
    assert.equal(requests.length, before + 1);
    const firstSource = randomUUID(); await execute('FIRST_ONLY', { sessionId: firstSource });
    const first = await native.prepareClaudeRegeneration({ sessionId: firstSource, expectedText: 'FIRST_ONLY', expectedReply: 'FIRST_REPLY' });
    assert.equal(first.beforeId, undefined);
    const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3f8AAAAASUVORK5CYII=' } };
    const imageSource = randomUUID(); await execute('IMAGE_PREFIX', { sessionId: imageSource });
    await execute([{ type: 'text', text: 'NATIVE_IMAGE' }, image], { resume: imageSource });
    const imagePlan = await native.prepareClaudeRegeneration({ sessionId: imageSource, expectedText: 'NATIVE_IMAGE', expectedReply: 'FIRST_REPLY', replacementText: 'EDITED_IMAGE' });
    assert(imagePlan.beforeId);
    await execute(imagePlan.prompt, { sessionId: randomUUID(), resume: imageSource, forkSession: true, resumeSessionAt: imagePlan.beforeId, resumeDropsTurn: imagePlan.userId });
    assert(JSON.stringify(requests.at(-1).messages).includes(image.source.data)); assert(JSON.stringify(requests.at(-1).messages).includes('EDITED_IMAGE'));
    await execute('/compact', { resume: branch, cwd: moved });
    await execute('AFTER_COMPACT', { resume: branch, cwd: moved });
    const compactPlan = await native.prepareClaudeRegeneration({ sessionId: branch, expectedText: 'AFTER_COMPACT', expectedReply: 'FIRST_REPLY', replacementText: 'EDITED_AFTER_COMPACT' });
    assert(compactPlan.beforeId);
    await execute(compactPlan.prompt, { cwd: moved, sessionId: randomUUID(), resume: branch, forkSession: true, resumeSessionAt: compactPlan.beforeId, resumeDropsTurn: compactPlan.userId });
    assert(JSON.stringify(requests.at(-1).messages).includes('EDITED_AFTER_COMPACT'));
    // The official guard rejects an unobserved turn even if the source changes
    // in the final gap between Main's stat check and CLI loading its history.
    const guardedCount = requests.length;
    await fs.appendFile(compactPlan.sessionFilePath, JSON.stringify({ type: 'user', uuid: randomUUID(), parentUuid: compactPlan.userId,
      sessionId: branch, cwd: moved, timestamp: new Date().toISOString(), message: { role: 'user', content: 'UNOBSERVED_USER' } }) + '\n');
    await assert.rejects(() => execute(compactPlan.prompt, { cwd: moved, sessionId: randomUUID(), resume: branch, forkSession: true, resumeSessionAt: compactPlan.beforeId, resumeDropsTurn: compactPlan.userId }));
    assert.equal(requests.length, guardedCount);
    // A source that advanced is refused before a model call; no automatic replay.
    await execute('NEW_NATIVE_MESSAGE', { resume: source });
    await assert.rejects(() => native.assertClaudeRegenerationUnchanged(plan), /TURN_CHANGED/);
    await assert.rejects(() => native.prepareClaudeRegeneration({ sessionId: source, expectedText: 'NATIVE_SECOND', expectedReply: 'SECOND_REPLY' }), /TURN_CHANGED/);
    const report = { officialCli: cli, isolated: true, realAccount: false, nativeToolContextPreserved: true, sourceUnchanged: true,
      sameWindowBranchIdVerified: true, cwdChanged: true, originalCwdUnavailable: true, firstTurnHasNoNativePredecessor: true, nativeImagePreserved: true,
      compactedSessionRegenerated: true, nativeDiscardGuardVerified: true, staleSourceRefused: true, output };
    await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
  } catch (error) { errors.push(String(error)); throw error; }
  finally {
    await fs.writeFile(path.join(output, 'synthetic-requests.json'), JSON.stringify({ requests, errors }, null, 2));
    for (const k of Object.keys(process.env)) delete process.env[k]; Object.assign(process.env, originalEnv);
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
});
