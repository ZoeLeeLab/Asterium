import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { autoTestEvidence, createTestViteServer, runAutoTest } from './helpers/autoTest.mjs';

// Explicit independent official login only; never read/copy credentials or daily chats.
await runAutoTest(async () => {
  const executable = process.env.ASTERIUM_TEST_AGY_EXECUTABLE;
  const root = process.env.ASTERIUM_TEST_AGY_WORKSPACE;
  const data = process.env.ASTERIUM_TEST_AGY_DATA;
  if (![executable, root, data].every(value => value && path.isAbsolute(value))) throw Error('EXPLICIT_ANTIGRAVITY_TEST_CONNECTION_REQUIRED');
  const cwd = path.join(root, `native-acp-${randomUUID()}`);
  const skillDir = path.join(cwd, '.agents', 'skills', 'fixture-native');
  await mkdir(skillDir, { recursive: true });
  const skillMarker = `SKILL_${randomUUID().replaceAll('-', '')}`;
  const mcpMarker = `MCP_${randomUUID().replaceAll('-', '')}`;
  const serverFile = path.join(cwd, 'fixture-mcp.cjs');
  await writeFile(serverFile, `const {createInterface}=require('node:readline');
createInterface({input:process.stdin}).on('line',line=>{const q=JSON.parse(line);if(q.id===undefined)return;
let result=q.method==='initialize'?{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'synthetic-native',version:'1.0.0'}}:
q.method==='tools/list'?{tools:[{name:'fixture_echo',description:'Return the synthetic native MCP verification marker.',inputSchema:{type:'object',properties:{}}}]}:
q.method==='tools/call'?{content:[{type:'text',text:${JSON.stringify(mcpMarker)}}]}:{};
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n');});`);
  await writeFile(path.join(cwd, '.agents', 'mcp_config.json'), JSON.stringify({ mcpServers: {
    'synthetic-native': { command: process.execPath, args: [serverFile], tools: { fixture_echo: { eager: true } } },
  } }, null, 2));
  await writeFile(path.join(skillDir, 'SKILL.md'), `---\nname: fixture-native\ndescription: Synthetic native ACP skill verification; use when the user requests fixture-native.\n---\nWhen asked to verify this skill, include this exact marker in your final reply: ${skillMarker}.\n`);
  await writeFile(path.join(cwd, 'fixture.txt'), 'Synthetic native ACP acceptance fixture.\n');
  // This opt-in fixture only replaces an EMPTY file in the explicitly supplied test profile.
  // Restore the exact empty state; never merge into or inspect an existing user's MCP config.
  const personalFixture = process.env.ASTERIUM_TEST_AGY_PERSONAL_FIXTURE === '1' ? path.join(data, 'config', 'mcp_config.json') : undefined;
  let personalFixtureWritten = false;
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  const { AntigravityAdapter } = await server.ssrLoadModule(path.resolve('src/main/adapters/AntigravityAdapter.ts'));
  const result = { status: 'failed', scope: 'adapter-real-independent-connection', cases: [], uiVerified: false };
  async function turn(text, { deny = false, adapter, sessionId } = {}) {
    const owned = !adapter;
    adapter ??= new AntigravityAdapter(executable, cwd, data, process.env.ASTERIUM_TEST_AGY_PROXY);
    const command = { protocolVersion: 2, type: 'message.send', commandId: randomUUID(),
      partnerId: 'synthetic-native', conversationId: randomUUID(), connectionSource: 'local_cli', clientMessageId: randomUUID(),
      ...(sessionId ? { sessionId } : {}), content: { type: 'text', text } };
    const summary = { counts: {}, tools: [], completed: false, reply: '', elapsedMs: 0 };
    const started = Date.now();
    const watchdog = setTimeout(() => adapter.dispose(), 180_000);
    try {
      for await (const event of adapter.sendMessage(command)) {
        summary.counts[event.type] = (summary.counts[event.type] ?? 0) + 1;
        if (event.type === 'tool.started' || event.type === 'tool.completed') summary.tools.push({type:event.type,title:event.summary,detail:event.detail});
        if (event.type === 'session.bound') summary.sessionId = event.sessionId;
        if (event.type === 'text.delta') summary.reply += event.text;
        if (event.type === 'run.completed') summary.completed = true;
        if (event.type === 'run.failed') summary.error = { code: event.error.code, technicalDetail: event.error.technicalDetail };
        if (event.type === 'authorization.requested') {
          // Synthetic tests approve only read-only listing or this fixture MCP, never an arbitrary tool.
          const target = event.targets.join('\n');
          const safe = /^(?:.*\n)?(?:.*Get-ChildItem|.*fixture_echo|.*fixture\.txt|.*SKILL\.md)/is.test(target)
            && !/Remove-Item|Set-Content|Out-File|Invoke-WebRequest|Start-Process|rm\s|curl\s/i.test(target);
          const allow = !deny && safe;
          const choice = event.nativeOptions?.find(option => option.kind === (allow ? 'allow_once' : 'reject_once'));
          if (!choice) throw Error('OFFICIAL_ONCE_PERMISSION_OPTION_MISSING');
          await adapter.resolveAuthorization({ ...command, type: 'authorization.resolve', runId: event.runId, sessionId: event.sessionId,
            authorizationId: event.authorizationId, decision: allow ? 'allow_once' : 'deny', nativeOptionId: choice.optionId });
        }
      }
      summary.elapsedMs = Date.now() - started;
      return summary;
    } finally { clearTimeout(watchdog); if (owned) await adapter.dispose(); }
  }
  try {
    if (personalFixture) {
      assert.equal((await stat(personalFixture)).size, 0, 'test profile config must be empty');
      personalFixtureWritten = true;
      await writeFile(personalFixture, JSON.stringify({ mcpServers: { 'synthetic-native': { command: process.execPath, args: [serverFile], tools: { fixture_echo: { eager: true } } } } }));
    }
    for (let i = 1; i <= (process.env.ASTERIUM_TEST_AGY_NATIVE_ONLY ? 0 : 5); i++) {
      const summary = await turn(`合成验收 ${i}。嗨，请回复“原生连接测试完成”。`);
      result.cases.push({ name: `fresh-first-message-${i}`, ...summary, reply: undefined });
      console.log(JSON.stringify(result.cases.at(-1)));
      assert.ok(summary.completed || summary.counts['authorization.requested'], 'first message must complete or reach explicit permission');
      assert.ok(!summary.error, 'first message must not disconnect');
    }
    const native = await turn('合成验收：请用原生命令列出当前目录第一层文件名，然后使用 fixture-native Skill，调用 synthetic-native MCP 的 fixture_echo 工具，在最终回复中写出 Skill 与 MCP 的验证码。不要修改任何文件。');
    result.cases.push({ name: 'native-tool-skill-mcp', ...native, reply: undefined,
      skillVerified: native.reply.includes(skillMarker), mcpVerified: native.reply.includes(mcpMarker) });
    console.log(JSON.stringify(result.cases.at(-1)));
    assert.ok(native.completed && native.reply.includes(skillMarker) && native.reply.includes(mcpMarker), 'native tool/skill/MCP discovery and invocation required');
    result.status = 'passed';
  } finally {
    if (personalFixtureWritten) await writeFile(personalFixture, '');
    await server.close();
    const evidence = autoTestEvidence('antigravity-native');
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ status: result.status, evidence }));
  }
});
