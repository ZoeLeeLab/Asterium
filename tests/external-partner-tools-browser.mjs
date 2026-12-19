/* global window, document */
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { runAutoTest, createTestViteServer, launchTestBrowser, autoTestEvidence } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const evidence = autoTestEvidence('external-partner-tools-browser', process.env.ASTERIUM_UI_EVIDENCE_DIR);
  await mkdir(evidence, { recursive: true });
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  let browser;
  const errors = [];
  try {
    await server.listen();
    const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    const state = createTestState();
    const partner = { id: 'fixture-external', sourceMode: 'existing_thread', serviceType: 'cyberboss_server', serviceUrl: 'https://computer.tail-test.ts.net', threadId: 'fixture-native-thread', credentialRef: 'fixture-login-ref',
      publicIdentity: { displayName: '合成伙伴', mentionName: '合成伙伴', introduction: '合成界面验收资料', expertise: '' }, status: 'online', accent: '#777', createdAt: new Date(0).toISOString(), isPrototype: false, configured: true, connectionLabel: '合成连接', connectionStatus: 'connected' };
    state.partners = [partner]; state.conversations = [{ id: 'fixture-chat', partnerId: partner.id, sessionId: partner.threadId, title: '合成主对话', isPrimaryThread: true, updatedAt: new Date(0).toISOString(), messages: [] }];
    state.activePartnerId = partner.id; state.activeConversationId = 'fixture-chat';
    state.projects = []; state.groupChats = [];
    state.userProfile.displayName = '合成用户'; state.userProfile.introduction = '';
    browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
    for (const mode of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: mode === 'light' ? 1600 : 1100, height: 1000 }, reducedMotion: 'reduce' });
      await context.addInitScript(({ state, mode }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(state));
        localStorage.setItem('asterium.appearance.v1', JSON.stringify({ mode, theme: 'asterium' }));
        window.fixturePairCalls = [];
        let paired = false;
        window.asteriumAgents = { onEvent: () => () => {} };
        window.asteriumPartnerTools = {
          status: async () => ({ state: paired ? 'paired' : 'unpaired', ...(paired ? { credentialId: 'fixture-id' } : {}) }),
          pair: async id => { window.fixturePairCalls.push(id); paired = true; return { state: 'paired', credentialId: 'fixture-id', requiresToolReload: false }; },
          disconnect: async () => { paired = false; return { state: 'unpaired' }; },
          groupBridge: async () => ({ version: 1, connectionId: '00000001-0000-4000-8000-000000000001', state: 'stopped' }),
        };
        window.asteriumStudioMcp = { status: async () => ({ running: true, configuration: { enabled: true, port: 17361, publicOrigin: 'https://computer.tail-test.ts.net' }, credentials: [] }) };
      }, { state, mode });
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/#/chat`);
      await page.getByRole('button', { name: '伙伴能力中心', exact: true }).click();
      await page.getByRole('button', { name: '伙伴管理', exact: true }).click();
      await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
      const services = page.getByRole('combobox', { name: '服务类型' });
      await services.waitFor();
      assert.deepEqual(await services.locator('option').allTextContents(), ['CyberBoss（服务器版）', 'RikkaHub', 'Operit']);
      const note = page.getByText(/配置星丛桥接接口/);
      await note.waitFor();
      await page.screenshot({ path: path.join(evidence, mode + '-services.png') });
      for (const provider of ['rikkahub', 'operit']) {
        await services.selectOption(provider);
        await page.getByLabel('Web 服务地址', { exact: true }).waitFor();
        assert.equal(await note.count(), 0);
      }
      await services.selectOption('cyberboss_server');
      await note.waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false);
      await page.getByRole('button', { name: /合成伙伴/ }).first().click();
      const discard = page.getByRole('button', { name: '放弃修改', exact: true });
      const pair = page.getByRole('button', { name: '连接单聊工具', exact: true });
      await discard.or(pair).first().waitFor();
      if (await discard.isVisible()) await discard.click();
      await pair.waitFor();
      assert.deepEqual(await page.evaluate(() => window.fixturePairCalls), []);
      await page.getByRole('button', { name: '连接单聊工具', exact: true }).click();
      await page.getByText('工具已配对', { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.fixturePairCalls), [partner.id]);
      await page.screenshot({ path: path.join(evidence, `${mode}-paired.png`) });
      await page.getByRole('button', { name: '手动配置', exact: true }).click();
      await page.getByRole('button', { name: '生成单聊工具凭据', exact: true }).waitFor();
      await page.getByRole('button', { name: '工具服务设置', exact: true }).click();
      await page.getByRole('button', { name: '返回此伙伴的单聊工具', exact: true }).click();
      await page.getByRole('button', { name: '生成单聊工具凭据', exact: true }).waitFor();
      assert.equal(await page.getByRole('option').filter({ hasText: '合成伙伴' }).count(), 1);
      await page.screenshot({ path: path.join(evidence, `${mode}-manual-return.png`) });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false);
      await context.close();
    }
    assert.deepEqual(errors, []);
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify({ passed: true, modes: ['light', 'dark'], errors, synthetic: true, liveModels: false }, null, 2));
    console.log(JSON.stringify({ passed: true, evidence }));
  } finally { await browser?.close(); await server.close(); }
});
