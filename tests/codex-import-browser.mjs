import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runAutoTest, autoTestOutput, createTestViteServer, launchTestBrowser } from './helpers/autoTest.mjs';

// Real settings/chat UI with synthetic bridges; Main authorization is covered by nativeSessionIpc/codexThreadImport.
await runAutoTest(async () => {
  const output = autoTestOutput(); await fs.mkdir(output, { recursive: true });
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  await server.listen(); let browser;
  const nativeCwd = 'K:\\fixture-native-A', defaultCwd = 'K:\\fixture-default-B', checks = [];
  try {
    const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
    for (const kind of ['new', 'configured', 'empty']) for (const theme of ['light', 'dark']) {
      const state = createTestState(), partner = state.partners.find(p => p.id === 'fixture-local-a');
      Object.assign(partner, { isPrototype: false, adapterType: 'codex_cli', connectionKind: 'local_codex', location: 'local', sessionMode: 'new',
        partnerRoot: kind === 'configured' ? defaultCwd : undefined, partnerRootGrantId: kind === 'configured' ? 'fixture-default' : undefined,
        workingDirectories: [], workspaceGrantIds: [], codexRuntimeId: 'fixture-runtime',
        profileManagement: { userProfile: false, personality: false, memoryMode: 'none' } });
      const context = await browser.newContext({ viewport: { width: 1536, height: 1024 }, reducedMotion: 'reduce' });
      await context.addInitScript(({ state, theme, nativeCwd, defaultCwd, kind }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(state)); localStorage.setItem('asterium.theme.v1', theme);
        globalThis.__manualDirectorySelections = 0;
        const nativeGrant = { grantId: 'fixture-native', displayPath: nativeCwd }, listeners = [];
        const defaults = new Map(kind === 'configured' ? [['fixture-local-a', { grantId: 'fixture-default', displayPath: defaultCwd }]] : []);
        const runtime = { runtimeId: 'fixture-runtime', executablePath: 'K:\\fixture-cli\\codex.exe', executableLabel: 'codex.exe', environment: 'global_cli', environmentLabel: '合成 Codex', codexHome: 'K:\\fixture-home', installed: true, loggedIn: true, version: '0.0.0', authMethod: 'synthetic' };
        const workspace = partnerId => ({ partnerId, cwd: defaults.get(partnerId), workspaces: [], version: defaults.has(partnerId) ? 1 : 0, unavailableGrantIds: [] });
        globalThis.asteriumAgents = {
          onEvent: () => () => {}, detectCodex: async () => ({ installed: true, loggedIn: true, runtimes: [runtime], recommendedRuntimeId: runtime.runtimeId }),
          getPartnerWorkspace: async id => workspace(id), onPartnerWorkspaceChanged: listener => { listeners.push(listener); return () => {}; },
          syncPartnerWorkspace: async (id, grantId) => { if (grantId) defaults.set(id, grantId === 'fixture-native' ? nativeGrant : { grantId, displayPath: defaultCwd }); return workspace(id); },
          selectWorkspace: async () => { globalThis.__manualDirectorySelections++; throw Error('Import must not open a second directory picker'); },
          chooseCodexThreadDirectory: async () => ({ date: '2026-01-01', unavailableCount: 0, threads: [{ selectionId: 'fixture-selection', threadId: 'fixture-thread', title: '合成原生线程', cwd: nativeCwd, directoryAvailable: true }] }),
          prepareCodexThreadImport: async () => nativeGrant,
          confirmCodexThreadImport: async (_id, partnerId) => {
            if (!defaults.has(partnerId)) { defaults.set(partnerId, nativeGrant); listeners.forEach(listener => listener(workspace(partnerId))); }
            return { kind: 'conversation', conversation: { id: 'fixture-import', partnerId, title: '合成原生线程', messages: [], sessionId: 'fixture-thread', importedCodexThread: true,
              updatedAt: '2026-01-01T00:00:00.000Z', workspaceBinding: { version: 0, cwdGrantId: nativeGrant.grantId, directory: nativeCwd } } };
          },
        };
      }, { state, theme, nativeCwd, defaultCwd, kind });
      const page = await context.newPage();
      page.on('pageerror', error => console.error('Synthetic renderer error:', error.message));
      await page.goto(server.resolvedUrls.local[0] + (kind === 'new' ? '#/settings/partners' : '#/settings?section=partners&partner=fixture-local-a'), { waitUntil: 'domcontentloaded' });
      if (kind === 'new') {
        await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
        await page.getByRole('button', { name: '邀请本地伙伴', exact: true }).click();
        await page.getByRole('button', { name: 'Codex', exact: true }).click();
      }
      await page.getByRole('button', { name: /检测 CLI 与登录状态/ }).click();
      await page.getByRole('button', { name: '导入已有线程', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '导入已有线程' });
      assert.equal(await page.getByRole('button', { name: '导入已有线程', exact: true }).evaluate(e => e.classList.contains('active')), true);
      assert.equal(await page.getByRole('button', { name: '开启新线程', exact: true }).evaluate(e => e.classList.contains('active')), false);
      await dialog.getByRole('radio', { name: /合成原生线程/ }).check();
      await dialog.getByRole('button', { name: kind === 'new' ? '确认选择' : '导入并打开', exact: true }).click();
      if (kind === 'new') {
        await page.getByText('已选择 合成原生线程', { exact: true }).waitFor();
        await page.locator('.partner-root-field').filter({ hasText: nativeCwd }).waitFor();
        await page.screenshot({ path: path.join(output, `new-auto-cwd-${theme}.png`) });
        await page.getByLabel('显示名称', { exact: false }).fill('合成导入伙伴');
        await page.getByLabel('称呼或 @ 名称', { exact: false }).fill('合成导入伙伴');
        await page.getByRole('button', { name: '确认邀请本地伙伴', exact: true }).click();
      }
      await page.getByRole('textbox', { name: /给 .* 发送消息/ }).waitFor();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('asterium.prototype.v7')).conversations.some(c => c.id === 'fixture-import'));
      const result = await page.evaluate(() => ({ state: JSON.parse(localStorage.getItem('asterium.prototype.v7')), manual: globalThis.__manualDirectorySelections }));
      const imported = result.state.conversations.find(c => c.id === 'fixture-import'), savedPartner = result.state.partners.find(p => p.id === imported.partnerId);
      assert.equal(imported.workspaceBinding.directory, nativeCwd);
      assert.equal(savedPartner.partnerRoot, kind === 'configured' ? defaultCwd : nativeCwd);
      assert.equal(result.manual, 0);
      await page.screenshot({ path: path.join(output, `import-${kind}-${theme}.png`) });
      checks.push({ kind, theme, nativeCwd: imported.workspaceBinding.directory, defaultCwd: savedPartner.partnerRoot, manualSelections: result.manual });
      await context.close();
    }
    console.log(JSON.stringify({ synthetic: true, modelsCalled: false, output, checks }, null, 2));
  } finally { await browser?.close(); await server.close(); }
});
