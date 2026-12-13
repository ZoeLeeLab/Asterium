/* global window, getComputedStyle */
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { autoTestEvidence, createTestViteServer, launchTestBrowser, runAutoTest } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  const fixture = createTestState();
  fixture.partners.push({ id: 'fixture-remote', sourceMode: 'existing_thread', serviceType: 'cyberboss_server', serviceUrl: 'https://host.example.test', threadId: 'fixture-native', publicIdentity: { displayName: '合成外部伙伴', introduction: '', expertise: '', mentionName: '合成外部伙伴' }, status: 'online', accent: '#8eaad0', createdAt: new Date(0).toISOString(), isPrototype: false, configured: true, connectionLabel: '合成宿主', connectionStatus: 'connected' });
  const browser = await launchTestBrowser(chromium, { headless: true, executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const evidence = autoTestEvidence('group-bridge-browser');
  const errors = [], layouts = [];
  try {
    for (const mode of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, reducedMotion: 'reduce' });
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(({ fixture, mode }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(fixture));
        localStorage.setItem('asterium.appearance.v1', JSON.stringify({ mode, theme: 'asterium' }));
        const connectionId = '00000001-0000-4000-8000-000000000001';
        let status = { configuration: { enabled: false, port: 17371, publicOrigin: '' }, running: false, connections: [{ connectionId, partnerId: 'fixture-remote', revision: 1, enabled: true, revoked: false, scopes: [{ roomId: 'fixture-room', membershipGeneration: 1, afterSeq: 0 }], connected: false, recentJobs: [{ jobId: 'fixture-job', roomId: 'fixture-room', state: 'unknown', createdAt: new Date(0).toISOString() }] }], rooms: [{ roomId: 'fixture-room', name: '合成测试群', memberIds: ['fixture-remote'], archived: false }] };
        window.fixtureBridgeActions = [];
        window.asteriumGroupBridge = {
          status: async () => structuredClone(status),
          configure: async value => { window.fixtureBridgeActions.push('configure'); status = { ...status, configuration: value, running: value.enabled }; return structuredClone(status); },
          create: async () => ({ connectionId, key: 'fixture-one-time-key' }),
          update: async (id, rooms, enabled) => { window.fixtureBridgeActions.push('update'); status.connections[0].enabled = enabled; return structuredClone(status); },
          resetKey: async () => ({ connectionId, key: 'fixture-one-time-key' }),
          revoke: async () => { status.connections[0].revoked = true; return structuredClone(status); },
          copy: async value => { window.fixtureBridgeActions.push(['copy', value]); },
        };
      }, { fixture, mode });
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/#/chat`);
      await page.getByRole('button', { name: '伙伴能力中心', exact: true }).click();
      await page.getByRole('button', { name: '群聊接入', exact: true }).click();
      await page.getByRole('button', { name: '保存服务设置' }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.fixtureBridgeActions), []);
      await page.getByText('结果待确认', { exact: false }).waitFor();
      await page.getByRole('switch', { name: /启用连接/ }).click();
      await page.getByText('已停用', { exact: true }).waitFor();
      await page.getByRole('button', { name: '重置 Key' }).click();
      await page.getByRole('button', { name: '复制连接配置' }).click();
      const copied = await page.evaluate(() => window.fixtureBridgeActions.find(value => Array.isArray(value) && value[0] === 'copy')[1]);
      assert.equal(JSON.parse(copied).connectionId, '00000001-0000-4000-8000-000000000001');
      await page.getByRole('button', { name: '隐藏 Key' }).click();
      for (const width of [2560, 1200]) {
        await page.setViewportSize({ width, height: 1440 });
        const layout = await page.locator('.group-bridge-settings').evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return { width: bounds.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, checkboxCount: element.querySelectorAll('input[type=checkbox]:not([role=switch])').length, switchDirection: getComputedStyle(element.querySelector('label.group-bridge-room-choice')).flexDirection };
        });
        assert.ok(layout.scrollWidth <= layout.clientWidth + 1, JSON.stringify(layout));
        assert.equal(layout.checkboxCount, 0);
        assert.equal(layout.switchDirection, 'row');
        layouts.push({ mode, viewportWidth: width, ...layout });
        await page.screenshot({ path: path.join(evidence, `group-bridge-${mode}-${width}.png`) });
      }
      await page.getByRole('button', { name: '返回能力中心' }).click();
      await page.getByRole('button', { name: '群聊接入', exact: true }).waitFor();
      await page.close();
    }
    assert.deepEqual(errors, []);
    const result = { status: 'passed', mode: 'renderer-only-synthetic-IPC', realApiCalled: false, layouts, cases: ['normal-chat-capability-entry', 'independent-group-detail', 'no-auto-enable', 'per-connection-disable', 'key-copy-hide', 'overview-return', 'light-dark', '2560-and-1200-no-horizontal-overflow'] };
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, evidence }));
  } finally { await browser.close(); await server.close(); }
});
