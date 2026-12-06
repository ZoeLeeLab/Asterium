/* global window, document, Node */
import assert from 'node:assert/strict';
import { mkdir, writeFile, cp } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import { createPackage } from '@electron/asar';
import electronPath from 'electron';
import { _electron as electron } from 'playwright-core';
import { runAutoTest, autoTestOutput, autoTestEvidence, launchTestElectron } from './helpers/autoTest.mjs';
import { CHATGPT_ISSUER } from '../src/main/oauth/chatGptOidc.ts';

// Build current source, with only the external browser launch intercepted.
// Real Main + restricted Preload + Renderer + loopback listener; no private profile or model.
await runAutoTest(async () => {
  const evidence = autoTestEvidence('chatgpt-oauth-electron'); await mkdir(evidence, { recursive: true });
  const source = path.join(autoTestOutput(), 'app'), runtime = path.join(autoTestOutput(), 'runtime');
  const profile = autoTestOutput(); await mkdir(profile, { recursive: true });
  const buildDir = path.join(source, '.vite/build'); await mkdir(buildDir, { recursive: true });
  const account = { id: 'chatgpt-oauth-00000000-0000-4000-8000-000000000001', clientId: 'synthetic-client', subject: 'synthetic-subject', label: 'ChatGPT · 合成验收账号 · 0001', connected: true };
  await writeFile(path.join(profile, 'chatgpt-oauth.v1.json'), JSON.stringify({ version: 1, hostId: 'urn:uuid:00000000-0000-4000-8000-000000000002', accounts: [account] }));
  await build({ configFile: 'vite.renderer.config.ts', base: './', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir: path.join(source, '.vite/renderer/main_window') } });
  for (const [entry, fileName] of [['src/main/main.ts', 'main.js'], ['src/preload/preload.ts', 'preload.js'], ['src/preload/startupPreload.ts', 'startupPreload.js'], ['src/preload/notificationPreload.ts', 'notificationPreload.js']]) {
    await build({ configFile: false, logLevel: 'error', cacheDir: autoTestOutput(), define: { MAIN_WINDOW_VITE_DEV_SERVER_URL: 'false', MAIN_WINDOW_VITE_NAME: '"main_window"' },
      build: { target: 'node22', outDir: buildDir, emptyOutDir: false, minify: false, lib: { entry: path.resolve(entry), formats: ['cjs'], fileName: () => fileName }, rollupOptions: { external: ['electron', ...builtinModules, /^node:/] } } });
  }
  await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'synthetic-oauth-acceptance', version: '0.0.0', main: 'harness.cjs' }));
  await writeFile(path.join(source, 'harness.cjs'), `
    const { shell, app } = require('electron');
    globalThis.oauthFixture = { browserOpened: false, host: undefined };
    shell.openExternal = async value => { const url = new URL(value); globalThis.oauthFixture.browserOpened = url.origin === ${JSON.stringify(CHATGPT_ISSUER)} && url.searchParams.get('client_id') === 'dynamic_agent_client'; globalThis.oauthFixture.host = url.searchParams.get('ext_agent_host_id'); };
    process.on('uncaughtException', () => app.exit(1));
    process.on('unhandledRejection', () => app.exit(1));
    require('./.vite/build/main.js');
  `);
  await cp(path.dirname(electronPath), runtime, { recursive: true });
  await createPackage(source, path.join(runtime, 'resources/app.asar'));
  const launch = () => launchTestElectron(electron, { executablePath: path.join(runtime, path.basename(electronPath)), args: [`--user-data-dir=${profile}`], timeout: 30000 });
  let application = await launch();
  const checkModelActions = async page => {
    const modelInput = await page.getByRole('combobox', { name: '模型', exact: true }).boundingBox();
    const fetchButton = await page.getByRole('button', { name: '拉取模型', exact: true }).boundingBox();
    const usageButton = await page.getByRole('button', { name: '管理 ChatGPT 用量', exact: true }).boundingBox();
    assert.ok(fetchButton && usageButton);
    assert.ok(modelInput && modelInput.width <= 421, 'model input uses the shared compact width');
    assert.ok(Math.abs(fetchButton.y - usageButton.y) <= 1, 'model actions share one row');
    assert.ok(fetchButton.width < 220 && usageButton.width < 220, 'model actions fit their labels');
    assert.ok(usageButton.x >= fetchButton.x + fetchButton.width, 'usage follows model refresh');
  };
  try {
    let page = application.windows().find(p => p.url().includes('/index.html'));
    if (!page) { page = await application.waitForEvent('window', p => p.url().includes('/index.html')); }
    await page.getByLabel('主要页面').waitFor();
    await page.evaluate(() => { window.location.hash = '#/settings/partners'; });
    await page.getByRole('heading', { name: '伙伴管理', exact: true }).waitFor();
    await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
    await page.getByRole('button', { name: '添加新伙伴', exact: true }).click();
    await page.getByRole('button', { name: '添加 ChatGPT 账号', exact: true }).click();
    assert.equal(await page.getByLabel('API Key', { exact: true }).count(), 0);
    const snapshot = await page.evaluate(() => window.asteriumAgents.chatGptOAuth.status());
    assert.equal(snapshot.accounts.length, 1); assert.equal(snapshot.accounts[0].label, account.label);
    await page.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click();
    await page.getByRole('button', { name: '取消登录', exact: true }).waitFor();
    const launched = await application.evaluate(() => globalThis.oauthFixture);
    assert.equal(launched.browserOpened, true); assert.match(launched.host, /^urn:uuid:/);
    const waiting = await page.evaluate(() => window.asteriumAgents.chatGptOAuth.status());
    assert.equal(waiting.phase, 'waiting'); assert.ok(!JSON.stringify(waiting).includes('code_verifier'));
    await page.getByRole('button', { name: '取消登录', exact: true }).click();
    await page.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).waitFor();
    assert.equal((await page.evaluate(() => window.asteriumAgents.chatGptOAuth.status())).phase, 'cancelled');
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: '通用', exact: true }).click();
    await page.getByRole('button', { name: '放弃修改', exact: true }).click();
    await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
    await application.close();
    application = await launch();
    page = application.windows().find(p => p.url().includes('/index.html'));
    if (!page) page = await application.waitForEvent('window', p => p.url().includes('/index.html'));
    await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: '伙伴管理', exact: true }).click();
    await page.getByRole('heading', { name: '伙伴管理', exact: true }).waitFor();
    await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
    await page.getByRole('button', { name: '添加新伙伴', exact: true }).click();
    await page.getByRole('button', { name: account.label, exact: true }).click();
    const panel = page.getByRole('region', { name: 'ChatGPT 授权' });
    await panel.getByText('已连接', { exact: true }).waitFor();
    assert.equal(await panel.getByRole('button', { name: '退出此账号', exact: true }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: 'ChatGPT', exact: true }).count(), 1);
    const order = await panel.evaluate(element => {
      const accountRow = element.querySelector('.chatgpt-oauth-account');
      const login = element.querySelector('[data-oai-siwc-button]');
      const model = element.querySelector('[aria-label="模型"]');
      const advanced = element.querySelector('details');
      const signOut = element.querySelector('.chatgpt-oauth-signout');
      return [[login, accountRow], [accountRow, model], [model, advanced], [advanced, signOut]].every(([a,b]) => a && b && Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(order, true);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await checkModelActions(page);
    const oauthWidth = (await page.getByRole('combobox', { name: '模型', exact: true }).boundingBox()).width;
    await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
    const apiWidth = (await page.getByRole('combobox', { name: '模型', exact: true }).boundingBox()).width;
    assert.ok(Math.abs(apiWidth - oauthWidth) <= 1, 'API Key and OAuth share the model input width');
    await page.getByRole('button', { name: account.label, exact: true }).click();
    await page.screenshot({ path: path.join(evidence, 'oauth-2k.png') });
    await page.locator('.api-connection-config').screenshot({ path: path.join(evidence, 'oauth-panel.png') });
    await page.setViewportSize({ width: 1280, height: 900 });
    await checkModelActions(page);
    await page.screenshot({ path: path.join(evidence, 'oauth-1280.png') });
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: '通用', exact: true }).click();
    await page.getByRole('button', { name: '放弃修改', exact: true }).click();
    await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: /^外观/ }).click();
    await page.getByRole('radio', { name: '深色', exact: true }).check();
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: '伙伴管理', exact: true }).click();
    await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
    await page.getByRole('button', { name: '添加新伙伴', exact: true }).click();
    await page.getByRole('button', { name: account.label, exact: true }).click();
    await page.setViewportSize({ width: 2560, height: 1440 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await checkModelActions(page);
    await page.screenshot({ path: path.join(evidence, 'oauth-dark-2k.png') });
    await page.getByRole('navigation', { name: '设置菜单' }).getByRole('button', { name: '通用', exact: true }).click();
    await page.getByRole('button', { name: '放弃修改', exact: true }).click();
    await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
  } finally { await application.close(); }
  const result = { status: 'passed', mode: 'source-electron', realApiCalled: false, cases: ['synthetic-connected-account', 'real-settings-entry', 'restricted-preload', 'official-authorization-url', 'cancel-listener', 'restart-account-state', 'no-key-field', 'login-account-model-advanced-signout-order', 'light-dark-2k-and-1280-layout', 'discard-and-clean-exit'] };
  await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify({ ...result, evidence }));
});
