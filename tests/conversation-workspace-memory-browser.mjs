import { runAutoTest, autoTestOutput, createTestViteServer, launchTestBrowser } from './helpers/autoTest.mjs';
import { chromium } from 'playwright-core';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

// Synthetic renderer-only acceptance. No user profile, native CLI or model calls.
await runAutoTest(async () => {
  const output = autoTestOutput(); await mkdir(output, { recursive: true });
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  await server.listen(); let browser;
  try {
    const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    const state = createTestState();
    const partner = state.partners.find(p => p.id === 'fixture-local-a');
    Object.assign(partner, { isPrototype: false, connectionKind: 'local_codex', location: 'local', codexRuntimeId: 'fixture-runtime',
      partnerRoot: 'K:\\fixture-A', partnerRootGrantId: 'fixture-A', workingDirectories: ['K:\\fixture-shared'], workspaceGrantIds: ['fixture-shared'],
      profileManagement: { userProfile: false, personality: false, memoryMode: 'asterium' } });
    for (const c of state.conversations.filter(c => c.partnerId === partner.id)) Object.assign(c, { partnerRoot: 'K:\\fixture-A', partnerRootGrantId: 'fixture-A', sessionId: `native-${c.id}` });
    browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
    const checks = [];
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      await context.addInitScript(({ state, theme }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(state)); localStorage.setItem('asterium.theme.v1', theme);
        globalThis.__sourceReads = 0;
        const record = { schemaVersion: 1, memoryId: 'fixture-memory', partnerId: 'fixture-local-a', type: 'stable_fact', status: 'active', weight: 4,
          body: '合成记忆：一起确认项目需求，再开始实现。', tags: ['合成资料'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
          comments: [{ commentId: 'fixture-comment', content: '补充的合成记录，用于检查长文本换行与滚动。'.repeat(10), createdAt: '2026-01-02T00:00:00.000Z' }],
          sources: Array.from({ length: 5 }, (_, i) => ({ kind: 'single_chat', conversationId: 'conversation-a-1', messageId: `qq-user:fixture-${i}-${'long-id-'.repeat(40)}`,
            frozenExcerpt: { capturedAt: '2026-01-01T00:00:00.000Z', messages: [{ messageId: `fixture-message-${i}`, authorType: 'user', authorId: 'user',
              createdAt: '10:05', occurredAt: '2026-01-01T10:05:00.000Z', content: `第 ${i + 1} 条合成来源原文，检查长段落和标识不会撑宽卡片。`, contentHash: 'f'.repeat(64), offset: 0 }] } })) };
        globalThis.asteriumMemory = { query: async ({ partnerId }) => ({ partnerId, archiveVersion: 'fixture', records: [record], fallbackMemoryIds: [record.memoryId] }),
          briefing: async () => undefined, onChanged: () => () => {},
          readSource: async ({ sourceIndex }) => { globalThis.__sourceReads++; return [{ index: sourceIndex, result: { state: 'frozen', reason: 'source_access_denied', source: record.sources[sourceIndex], messages: record.sources[sourceIndex].frozenExcerpt.messages } }]; } };
        globalThis.asteriumAgents = { onEvent: () => () => {}, selectWorkspace: async () => ({ grantId: 'fixture-B', displayPath: 'K:\\fixture-B' }),
          changeConversationWorkspace: async value => {
            globalThis.__changed = value;
            const c = state.conversations.find(c => c.id === value.conversationId);
            return { ...c, workspaceBinding: { version: 1, cwdGrantId: value.cwdGrantId, directory: 'K:\\fixture-B' } };
          } };
      }, { state, theme });
      const page = await context.newPage();
      await page.goto(server.resolvedUrls.local[0] + '#/chat');
      await page.locator('.partner-quick-card').getByRole('button', { name: '更换', exact: true }).click();
      await page.getByRole('button', { name: '选择其他文件夹…' }).click();
      await page.waitForFunction(() => globalThis.__changed?.conversationId === 'conversation-a-1');
      await page.locator('.partner-quick-card').getByTitle('K:\\fixture-B', { exact: true }).waitFor();
      const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('asterium.prototype.v7')));
      if (persisted.partners.find(p => p.id === 'fixture-local-a').partnerRoot !== 'K:\\fixture-A') throw new Error('Partner default changed');
      if (persisted.conversations.find(c => c.id === 'conversation-a-2').partnerRoot !== 'K:\\fixture-A') throw new Error('Other conversation changed');
      if (!(await page.locator('.partner-quick-card').innerText()).includes('仅可在伙伴设置中修改')) throw new Error('Existing explanation changed');
      await page.screenshot({ path: path.join(output, `workspace-${theme}.png`) });
      await page.goto(server.resolvedUrls.local[0] + '#/settings?section=memory&partner=fixture-local-a');
      await page.getByRole('button', { name: '查看记忆：合成记忆：一起确认项目需求，再开始实现。' }).click();
      const dialog = page.getByRole('dialog', { name: '记忆详情' });
      if (await page.evaluate(() => globalThis.__sourceReads) !== 0) throw new Error('Eager source reads');
      for (const size of [{ width: 2560, height: 1440 }, { width: 1280, height: 800 }, { width: 980, height: 700 }]) {
        await page.setViewportSize(size);
        await dialog.locator('.memory-source-cards details').first().evaluate(e => { e.open = true; });
        const bounds = await dialog.evaluate(e => ({ width: e.clientWidth, scroll: e.scrollWidth, body: e.querySelector('.memory-detail').clientWidth, bodyScroll: e.querySelector('.memory-detail').scrollWidth }));
        if (bounds.scroll > bounds.width + 1 || bounds.bodyScroll > bounds.body + 1) throw new Error(`Horizontal overflow: ${JSON.stringify({ size, bounds })}`);
        checks.push({ theme, size, bounds });
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await dialog.getByRole('button', { name: '查看上下文' }).first().click();
      await dialog.getByText('当前无法访问原消息，以下显示保存的摘录').waitFor();
      if (await dialog.getByText('原消息已删除', { exact: false }).count()) throw new Error('Incorrect deleted-source status');
      await dialog.locator('.memory-detail').evaluate(e => { e.scrollTop = 0; });
      await page.screenshot({ path: path.join(output, `memory-${theme}.png`) });
      await context.close();
    }
    console.log(JSON.stringify({ synthetic: true, nativeModelsCalled: false, output, checks }, null, 2));
  } finally { await browser?.close(); await server.close(); }
});
