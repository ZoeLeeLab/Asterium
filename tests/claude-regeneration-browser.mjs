import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runAutoTest, autoTestOutput, createTestViteServer, launchTestBrowser } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
 const output = autoTestOutput(), checks = [], server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
 await server.listen(); let browser;
 try {
  const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  for (const imported of [false, true]) for (const theme of ['light', 'dark']) for (const viewport of [{ width: 2560, height: 1440 }, { width: 1536, height: 1024 }, { width: 1280, height: 800 }]) {
   const state = createTestState(), partner = state.partners.find(p => p.id === 'fixture-local-a');
   Object.assign(partner, { isPrototype: false, sourceMode: 'local_cli', adapterType: 'claude_code', connectionKind: 'local_claude', location: 'local', sessionMode: 'new',
    partnerRoot: 'K:\\fixture-default', partnerRootGrantId: 'fixture-default', workingDirectories: [], workspaceGrantIds: [], profileManagement: { userProfile: false, personality: false, memoryMode: 'none' } });
   state.partners = [partner]; state.projects = []; state.groupChats = []; state.activePartnerId = partner.id;
   state.conversations = [{ id: 'fixture-chat', partnerId: partner.id, title: '合成 CC 对话', updatedAt: '', sessionId: 'fixture-native-source',
    ...(imported ? { importedNativeSession: { adapterType: 'claude_code', originalCwd: 'K:\\fixture-chat' } } : {}),
    workspaceBinding: { version: 1, cwdGrantId: 'fixture-chat-cwd', directory: 'K:\\fixture-chat' }, messages: [
     { id: 'fixture-user', authorId: 'asterium:user:local', content: '原来的问题', createdAt: '00:00' },
     { id: 'fixture-answer', authorId: partner.id, content: '原来的原生回复', runId: 'fixture-original-run', createdAt: '00:00', runState: 'completed' },
    ] }]; state.activeConversationId = 'fixture-chat';
   const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
   await context.addInitScript(({ state, theme }) => {
    localStorage.setItem('asterium.prototype.v7', JSON.stringify(state)); localStorage.setItem('asterium.theme.v1', theme);
    const fixture = globalThis.__claudeRegen = { calls: [], failure: false }; let listener, active;
    const emit = (type, fields = {}) => listener?.({ protocolVersion: 2, type, partnerId: 'fixture-local-a', conversationId: 'fixture-chat', connectionSource: 'local_cli',
     sessionId: active.session, runId: active.run, clientMessageId: active.command.clientMessageId, eventId: 'fixture-event-' + ++active.sequence,
     sequence: active.sequence, occurredAt: '2026-01-01T00:00:00.000Z', ...fields });
    globalThis.asteriumAgents = { onEvent: next => { listener = next; return () => { listener = undefined; }; },
     sendLocalCliMessage: async (adapter, partner, grant, extras, command) => {
      fixture.calls.push({ adapter, partner, grant, extras, command }); if (fixture.failure) throw Error(fixture.failure === 'first' ? 'CLAUDE_REGENERATION_FIRST_TURN_UNSUPPORTED' : 'synthetic preparation failure');
      active = { command, session: 'fixture-new-native-' + fixture.calls.length, run: 'fixture-new-run-' + fixture.calls.length, sequence: 0 };
      setTimeout(() => { emit('session.bound', { isNew: true }); emit('message.accepted'); if (fixture.calls.length < 3) { emit('text.delta', { text: '原生新回复 ' + fixture.calls.length }); emit('run.completed', { finishReason: 'end_turn' }); } }, 40);
      return { runId: active.run, sessionId: active.session };
     }, cancelRun: async () => emit('run.cancelled', { reason: '合成取消' }),
    };
   }, { state, theme });
   const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
   await page.goto(server.resolvedUrls.local[0] + '#/chat'); await page.getByText('原来的原生回复', { exact: true }).waitFor();
   await page.getByRole('button', { name: '重新生成', exact: true }).click(); await page.getByText('原生新回复 1', { exact: true }).waitFor();
   await page.getByRole('button', { name: '编辑并重新生成', exact: true }).click(); const editor = page.locator('.message-editor');
   await editor.locator('textarea').fill('编辑后的问题'); await editor.getByRole('button', { name: '重新生成', exact: true }).click();
   await page.getByText('原生新回复 2', { exact: true }).waitFor(); await page.screenshot({ path: path.join(output, `claude-${imported ? 'imported' : 'ordinary'}-${theme}-${viewport.width}.png`) });
   await page.getByRole('button', { name: '重新生成', exact: true }).click(); await page.getByRole('button', { name: '停止当前任务', exact: true }).click();
   await page.getByText('原生新回复 2', { exact: true }).waitFor(); await page.evaluate(() => { globalThis.__claudeRegen.failure = true; });
   await page.getByRole('button', { name: '重新生成', exact: true }).click(); await page.getByText('原生新回复 2', { exact: true }).waitFor();
   await page.locator('.run-notice').waitFor(); await page.evaluate(() => { globalThis.__claudeRegen.failure = 'first'; });
   await page.getByRole('button', { name: '重新生成', exact: true }).click(); await page.getByText(/CC 首轮暂不支持原生重答/).waitFor();
   await page.getByText('原生新回复 2', { exact: true }).waitFor(); const calls = await page.evaluate(() => globalThis.__claudeRegen.calls);
   assert.equal(calls.length, 5); assert(calls.every(c => c.adapter === 'claude_code' && c.grant === 'fixture-chat-cwd' && c.command.claudeRegenerate && !c.command.contextHandoff));
   assert.equal(calls[1].command.claudeRegenerate.replacementText, '编辑后的问题'); assert.deepEqual(errors, []);
   checks.push({ imported, theme, viewport, nativeIntent: true, sameWindow: true, cancelledRestored: true, failedRestored: true }); await context.close();
  }
  const result = { checks, output }; await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result));
 } finally { await browser?.close(); await server.close(); }
});
