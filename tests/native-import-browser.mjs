import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runAutoTest, autoTestOutput, createTestViteServer, launchTestBrowser } from './helpers/autoTest.mjs';

// Real settings/chat entry points; all accounts, grants and native sessions are synthetic.
await runAutoTest(async () => {
  const output = autoTestOutput(); await fs.mkdir(output, { recursive: true });
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  await server.listen(); let browser;
  const nativeCwd = 'K:\\fixture-native-A', defaultCwd = 'K:\\fixture-default-B', checks = [];
  try {
    const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    browser = await launchTestBrowser(chromium, { executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
    for (const adapter of ['claude_code', 'antigravity_acp']) for (const kind of ['new', 'configured', 'empty']) for (const theme of ['light', 'dark']) {
      const state = createTestState(), partner = state.partners.find(p => p.id === 'fixture-local-a');
      Object.assign(partner, { isPrototype: false, adapterType: adapter, connectionKind: adapter === 'claude_code' ? 'local_claude' : 'local_antigravity', location: 'local', sessionMode: 'new',
        partnerRoot: kind === 'configured' ? defaultCwd : undefined, partnerRootGrantId: kind === 'configured' ? 'fixture-default' : undefined,
        workingDirectories: [], workspaceGrantIds: [], profileManagement: { userProfile: false, personality: false, memoryMode: 'none' } });
      const context = await browser.newContext({ viewport: { width: 1536, height: 1024 }, reducedMotion: 'reduce' });
      await context.addInitScript(({ state, theme, nativeCwd, defaultCwd, kind, adapter }) => {
        localStorage.setItem('asterium.prototype.v7', JSON.stringify(state)); localStorage.setItem('asterium.theme.v1', theme);
        globalThis.__manualDirectorySelections = 0;
        const nativeGrant = { grantId: 'fixture-native', displayPath: nativeCwd }, listeners = [];
        const defaults = new Map(kind === 'configured' ? [['fixture-local-a', { grantId: 'fixture-default', displayPath: defaultCwd }]] : []);
        const workspace = partnerId => ({ partnerId, cwd: defaults.get(partnerId), workspaces: [], version: defaults.has(partnerId) ? 1 : 0, unavailableGrantIds: [] });
        globalThis.asteriumAgents = {
          onEvent: () => () => {}, detectClaude: async () => ({ installed: true, loggedIn: true, version: '2.1.292', executableLabel: 'claude.exe' }),
          detectAntigravity: async () => ({ installed: true, version: '0.0.0', executableLabel: 'agy.exe' }),
          getPartnerWorkspace: async id => workspace(id), onPartnerWorkspaceChanged: listener => { listeners.push(listener); return () => {}; },
          syncPartnerWorkspace: async (id, grantId) => { if (grantId) defaults.set(id, grantId === 'fixture-native' ? nativeGrant : { grantId, displayPath: defaultCwd }); return workspace(id); },
          selectWorkspace: async () => { globalThis.__manualDirectorySelections++; throw Error('Import must not require another directory picker'); },
          changeConversationWorkspace: async () => { throw Error('This fixture checks import, not a later directory change'); },
          importClaudeSession: async () => ({ selectionId: 'fixture-selection', sessionId: 'fixture-native-session', workspaceGrant: nativeGrant, sessionFilePath: 'K:\\fixture-home\\.claude\\projects\\fixture.jsonl' }),
          discoverAntigravitySessions: async () => ({ sessions: [{ selectionId: 'fixture-selection', sessionId: 'fixture-native-session', title: '合成原生会话', cwd: nativeCwd }] }),
          prepareNativeSessionImport: async () => ({ selectionId: 'fixture-selection', adapterType: adapter, sessionId: 'fixture-native-session', title: '合成原生会话', cwd: nativeCwd, workspaceGrant: nativeGrant }),
          confirmNativeSessionImport: async (_id, partnerId) => {
            if (!defaults.has(partnerId)) { defaults.set(partnerId, nativeGrant); listeners.forEach(listener => listener(workspace(partnerId))); }
            return { kind: 'conversation', conversation: { id: 'fixture-import', partnerId, title: '合成原生会话', messages: [], sessionId: 'fixture-native-session',
              importedNativeSession: { adapterType: adapter, originalCwd: nativeCwd }, updatedAt: '2026-01-01T00:00:00.000Z',
              workspaceBinding: { version: 0, cwdGrantId: nativeGrant.grantId, directory: nativeCwd } } };
          },
        };
      }, { state, theme, nativeCwd, defaultCwd, kind, adapter });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(server.resolvedUrls.local[0] + (kind === 'new' ? '#/settings/partners' : '#/settings?section=partners&partner=fixture-local-a'), { waitUntil: 'domcontentloaded' });
      if (kind === 'new') {
        await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
        await page.getByRole('button', { name: '邀请本地伙伴', exact: true }).click();
        await page.getByRole('button', { name: adapter === 'claude_code' ? 'Claude Code' : 'Google Antigravity（ACP）', exact: true }).click();
      }
      await page.getByRole('button', { name: adapter === 'claude_code' ? /检测 CLI 与登录状态/ : '检测 Antigravity' }).click();
      await page.getByRole('button', { name: '导入已有会话', exact: true }).click();
      if (adapter === 'claude_code') await page.getByRole('button', { name: '选择 Claude session JSONL', exact: true }).click();
      else {
        await page.getByRole('button', { name: '读取官方会话', exact: true }).click();
        await page.getByRole('button', { name: /合成原生会话/ }).click();
      }
      if (kind === 'new') {
        await page.locator('.partner-root-field').filter({ hasText: nativeCwd }).waitFor();
        if (adapter === 'antigravity_acp') assert.equal(await page.getByRole('button', { name: /合成原生会话/ }).getAttribute('aria-pressed'), 'true');
        await page.screenshot({ path: path.join(output, `${adapter}-auto-cwd-${theme}.png`) });
        await page.getByLabel('显示名称', { exact: false }).fill('合成导入伙伴');
        await page.getByLabel('称呼或 @ 名称', { exact: false }).fill('合成导入伙伴');
        await page.getByRole('button', { name: '确认邀请本地伙伴', exact: true }).click();
      }
      await page.getByRole('textbox', { name: /给 .* 发送消息/ }).waitFor();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('asterium.prototype.v7')).conversations.some(c => c.id === 'fixture-import'));
      const result = await page.evaluate(() => ({ state: JSON.parse(localStorage.getItem('asterium.prototype.v7')), manual: globalThis.__manualDirectorySelections }));
      const imported = result.state.conversations.find(c => c.id === 'fixture-import'), savedPartner = result.state.partners.find(p => p.id === imported.partnerId);
      assert.equal(imported.workspaceBinding.directory, nativeCwd); assert.equal(imported.sessionId, 'fixture-native-session');
      assert.equal(savedPartner.partnerRoot, kind === 'configured' ? defaultCwd : nativeCwd);
      assert.equal(savedPartner.resumeSessionId, undefined); assert.equal(result.manual, 0); assert.deepEqual(errors, []);
      assert.equal(await page.getByRole('button', { name: '更换目录', exact: true }).count(), adapter === 'claude_code' ? 1 : 0);
      await page.screenshot({ path: path.join(output, `${adapter}-${kind}-${theme}.png`) });
      checks.push({ adapter, kind, theme, nativeCwd: imported.workspaceBinding.directory, defaultCwd: savedPartner.partnerRoot, manualSelections: result.manual });
      await context.close();
    }
    console.log(JSON.stringify({ synthetic: true, modelsCalled: false, output, checks }, null, 2));
  } finally { await browser?.close(); await server.close(); }
});
