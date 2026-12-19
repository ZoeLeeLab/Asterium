import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runAutoTest, autoTestOutput, createTestViteServer, launchTestBrowser } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const output = autoTestOutput(); await fs.mkdir(output, { recursive: true });
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  await server.listen(); let browser;
  const checks = [];
  try {
    const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
    for (const theme of ['light', 'dark']) for (const viewport of [{ width: 2560, height: 1440 }, { width: 1536, height: 1024 }, { width: 1280, height: 800 }]) {
      const state = createTestState(), partner = state.partners.find(p => p.id === 'fixture-local-a');
      Object.assign(partner, { isPrototype: false, sourceMode: 'local_cli', adapterType: 'codex_cli', connectionKind: 'local_codex', location: 'local', sessionMode: 'new',
        partnerRoot: 'K:\\fixture-default', partnerRootGrantId: 'fixture-default', codexRuntimeId: 'fixture-runtime', workingDirectories: [], workspaceGrantIds: [],
        profileManagement: { userProfile: false, personality: false, memoryMode: 'none' } });
      state.partners = [partner]; state.projects = []; state.groupChats = []; state.activePartnerId = partner.id;
      state.conversations = [{ id: 'fixture-import', partnerId: partner.id, title: '合成导入线程', updatedAt: '', importedCodexThread: true, sessionId: 'fixture-original',
        workspaceBinding: { version: 1, cwdGrantId: 'fixture-chat-cwd', directory: 'K:\\fixture-chat' }, messages: [] }];
      state.activeConversationId = 'fixture-import';
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      await context.addInitScript(({ state, theme }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(state)); localStorage.setItem('asterium.theme.v1', theme);
        const turn = (id, question, answer) => ({ id, state: 'completed', items: [{ id: 'user-' + id, kind: 'user', text: question }, { id: 'assistant-' + id, kind: 'assistant', text: answer }] });
        const prefix = turn('fixture-prefix', '更早的问题', '更早的原生回复'), histories = new Map([['fixture-original', [turn('fixture-target', '原生历史中的问题', '原生历史中的旧回复'), prefix]]]);
        const calls = [], fixture = globalThis.__codexRegeneration = { calls, original: histories.get('fixture-original'), failure: false };
        let listener, active;
        const emit = (type, fields = {}) => listener?.({ protocolVersion: 2, type, partnerId: 'fixture-local-a', conversationId: 'fixture-import', connectionSource: 'local_cli',
          sessionId: active.thread, runId: active.run, clientMessageId: active.command.clientMessageId, eventId: 'fixture-event-' + ++active.sequence, sequence: active.sequence,
          occurredAt: '2026-01-01T00:00:00.000Z', ...fields });
        globalThis.asteriumAgents = {
          onEvent: next => { listener = next; return () => { listener = undefined; }; },
          codexImportedWorkspaceStatus: async () => ({ directory: 'K:\\fixture-chat', available: true }),
          readCodexHistory: async request => ({ turns: histories.get(request.threadId) ?? [] }),
          sendLocalCliMessage: async (adapter, partner, grant, extras, command) => {
            calls.push({ adapter, partner, grant, extras, command });
            if (fixture.failure) throw Error('Synthetic startup failure');
            active = { command, thread: 'fixture-fork-' + calls.length, run: 'fixture-run-' + calls.length, sequence: 0 };
            if (calls.length < 3) setTimeout(() => {
              emit('session.bound', { isNew: true }); emit('message.accepted'); emit('text.delta', { text: '原生重答结果 ' + calls.length });
              histories.set(active.thread, [turn(active.run, command.codexRegenerate.replacementText ?? '原生历史中的问题', '原生重答结果 ' + calls.length), prefix]);
              emit('run.completed', { finishReason: 'end_turn' });
            }, 40);
            else setTimeout(() => { emit('session.bound', { isNew: true }); emit('message.accepted'); }, 40);
            return { runId: active.run, sessionId: active.thread };
          },
          cancelRun: async () => emit('run.cancelled', { reason: '合成停止' }),
        };
      }, { state, theme });
      const page = await context.newPage(), errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.goto(server.resolvedUrls.local[0] + '#/chat');
      await page.getByText('原生历史中的旧回复', { exact: true }).waitFor();
      await page.getByRole('button', { name: '重新生成', exact: true }).click();
      await page.getByText('原生重答结果 1', { exact: true }).waitFor();
      await page.getByRole('button', { name: '编辑并重新生成', exact: true }).click();
      const editor = page.locator('.message-editor'); await editor.locator('textarea').fill('编辑后的问题');
      await editor.getByRole('button', { name: '重新生成', exact: true }).click();
      await page.getByText('原生重答结果 2', { exact: true }).waitFor();
      assert.equal(await page.getByText('原生历史中的旧回复', { exact: true }).count(), 0);
      await page.screenshot({ path: path.join(output, `regenerated-${theme}-${viewport.width}.png`) });
      await page.getByRole('button', { name: '重新生成', exact: true }).click();
      await page.getByRole('button', { name: '停止当前任务', exact: true }).click();
      await page.getByText('原生重答结果 2', { exact: true }).waitFor();
      await page.evaluate(() => { globalThis.__codexRegeneration.failure = true; });
      await page.getByRole('button', { name: '重新生成', exact: true }).click();
      await page.locator('.run-notice--failed').waitFor();
      await page.getByText('原生重答结果 2', { exact: true }).waitFor();
      const result = await page.evaluate(() => ({ calls: globalThis.__codexRegeneration.calls, original: globalThis.__codexRegeneration.original,
        saved: JSON.parse(localStorage.getItem('asterium.prototype.v7')) }));
      assert.equal(result.calls.length, 4); assert.equal(result.calls[0].command.codexRegenerate.turnId, 'fixture-target');
      assert.equal(result.calls[1].command.codexRegenerate.replacementText, '编辑后的问题');
      assert(result.calls.every(call => call.grant === 'fixture-chat-cwd'));
      assert.equal(result.saved.conversations.find(c => c.id === 'fixture-import').sessionId, 'fixture-fork-2');
      assert.equal(result.saved.partners[0].partnerRoot, 'K:\\fixture-default');
      assert.equal(result.original[0].items[1].text, '原生历史中的旧回复'); assert.deepEqual(errors, []);
      checks.push({ theme, viewport, nativeOnlyHistory: true, edited: true, cancellationRestored: true, startupFailureRestored: true, cwdPreserved: true });
      await context.close();
    }
    console.log(JSON.stringify({ modelsCalled: false, synthetic: true, output, checks }, null, 2));
  } finally { await browser?.close(); await server.close(); }
});
