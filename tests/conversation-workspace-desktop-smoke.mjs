/* global window */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { build, loadConfigFromFile } from 'vite';
import { chromium } from 'playwright-core';
import { autoTestEvidence, autoTestOutput, createTestNetServer, createTestViteServer, runAutoTest, spawnTestProcess } from './helpers/autoTest.mjs';

// Real Main/Preload/renderer with synthetic API partner and directories. No model request.
await runAutoTest(async () => {
  const require = createRequire(import.meta.url), root = process.cwd();
  const { default: Config } = require('@electron-forge/plugin-vite/dist/ViteConfig.js');
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, path.join(root, 'forge.config.ts'));
  const plugin = loaded.config.plugins.find(p => p.name === 'vite');
  const generator = new Config(plugin.config, root, true), output = autoTestOutput(), fixtures = autoTestOutput();
  await fs.mkdir(output, { recursive: true }); await fs.mkdir(fixtures, { recursive: true });
  await fs.writeFile(path.join(output, 'package.json'), JSON.stringify({ name: 'asterium-workspace-smoke', version: '0.0.0', main: '.vite/build/fixture-entry.cjs' }));
  for (const config of await generator.getBuildConfigs()) await build({ ...config, logLevel: 'error', build: { ...config.build, outDir: path.join(output, '.vite/build'), emptyOutDir: false } });
  for (const config of await generator.getRendererConfig()) await build({ ...config, logLevel: 'error', build: { ...config.build, outDir: path.join(output, '.vite/renderer/main_window'), emptyOutDir: false } });
  const userData = path.join(fixtures, 'profile'), a = path.join(fixtures, 'project-A'), b = path.join(fixtures, 'project-B');
  // Only the OS folder dialog is synthetic; directory granting and changing still use real Main/Preload IPC.
  await fs.writeFile(path.join(output, '.vite/build/fixture-entry.cjs'), `require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(b)}] }); require('./main.js');`);
  await Promise.all([userData, a, b].map(folder => fs.mkdir(folder, { recursive: true })));
  await fs.writeFile(path.join(userData, '.asterium-profile.v1.json'), JSON.stringify({ version: 1, profile: 'autotest' }));
  await fs.writeFile(path.join(userData, 'workspace-grants.v1.json'), JSON.stringify({ version: 1, grants: { 'fixture-A': a, 'fixture-B': b } }));
  await fs.writeFile(path.join(userData, 'conversation-workspaces.v1.json'), JSON.stringify({ version: 2, partners: { 'fixture-api': {
    partnerId: 'fixture-api', cwdGrantId: 'fixture-A', manualWorkspaceGrantIds: ['fixture-B'], projectWorkspaces: {}, version: 1, updatedAt: '2026-01-01T00:00:00.000Z',
  } } }));
  const loader = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  try {
    const { createTestState } = await loader.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
    const { SingleChatHistoryStore } = await loader.ssrLoadModule(path.resolve('src/main/conversation/SingleChatHistoryStore.ts'));
    const state = createTestState(), partner = state.partners.find(p => p.id === 'fixture-api');
    Object.assign(partner, { isPrototype: false, configured: true, credentialRef: 'fixture-never-loaded', endpoint: 'https://model.example.test',
      primaryWorkspaceGrantId: 'fixture-A', workspaceGrantIds: ['fixture-A', 'fixture-B'], workingDirectories: [a, b],
      profileManagement: { userProfile: false, personality: false, memoryMode: 'none' } });
    const conversations = ['one', 'two'].map(id => ({ id: `fixture-chat-${id}`, partnerId: partner.id, title: `合成项目 ${id}`, messages: [],
      sessionId: `fixture-native-${id}`, partnerRoot: a, partnerRootGrantId: 'fixture-A', updatedAt: '2026-01-01T00:00:00.000Z' }));
    state.partners = [partner]; state.conversations = conversations; state.projects = []; state.groupChats = [];
    state.activePartnerId = partner.id; state.activeConversationId = conversations[0].id;
    const { conversations: _chats, ...profile } = state; void _chats;
    const store = new SingleChatHistoryStore(userData);
    await store.initialize(async () => ({ profile, conversations, deletedConversationIds: [] })); await store.flush();
  } finally { await loader.close(); }

  const launches = [];
  const launch = async () => {
    const server = createTestNetServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const port = server.address().port; await new Promise(resolve => server.close(resolve));
    const child = spawnTestProcess(require('electron'), [output, '--asterium-profile=autotest', `--user-data-dir=${userData}`, `--remote-debugging-port=${port}`], {
      cwd: output, windowsHide: true, env: { ...process.env, ASTERIUM_STARTUP_SMOKE: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let diagnostic = ''; child.stderr.on('data', b => { diagnostic = (diagnostic + b).slice(-6000); });
    const deadline = Date.now() + 25_000; let browser, page;
    while (!page) {
      try {
        browser ??= await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        page = browser.contexts()[0].pages().find(p => p.url().includes('index.html') && !p.url().includes('startup.html'));
      } catch (cause) { if (Date.now() > deadline || child.exitCode !== null) throw new Error(diagnostic, { cause }); }
      if (Date.now() > deadline) throw new Error('Main window not ready: ' + diagnostic);
      if (!page) await new Promise(resolve => setTimeout(resolve, 100));
    }
    launches.push({ child, browser });
    await page.getByRole('button', { name: '伙伴能力中心', exact: true }).waitFor();
    return { child, browser, page };
  };
  const snapshot = page => page.evaluate(async () => ({ history: await window.asteriumConversations.openHistory(true), defaults: await window.asteriumAgents.getPartnerWorkspace('fixture-api'),
    environment: await window.asteriumEnvironment.get() }));
  try {
    const first = await launch(), page = first.page;
    const outbound = []; page.on('request', request => { if (/^https?:/.test(request.url())) outbound.push(request.url()); });
    await page.locator('.partner-quick-card').getByRole('button', { name: '更换目录', exact: true }).click();
    await page.locator('.partner-quick-card .quick-detail > strong').filter({ hasText: b }).waitFor();
    const changed = await snapshot(page);
    assert.equal(changed.environment.profile, 'autotest'); assert.equal(changed.defaults.cwd.grantId, 'fixture-A');
    const selectedBinding = changed.history.conversations.find(c => c.id === 'fixture-chat-one').workspaceBinding;
    assert.equal(selectedBinding.directory, b);
    assert.ok(selectedBinding.cwdGrantId);
    assert.equal(changed.history.conversations.find(c => c.id === 'fixture-chat-one').sessionId, 'fixture-native-one');
    assert.equal(changed.history.conversations.find(c => c.id === 'fixture-chat-two').partnerRootGrantId, 'fixture-A');
    assert.deepEqual(outbound, []);
    const evidence = autoTestEvidence('conversation-workspace-desktop');
    await page.screenshot({ path: path.join(evidence, 'changed.png') });
    first.child.kill(); await once(first.child, 'exit'); await first.browser.close();
    const restarted = await launch(), restored = await snapshot(restarted.page);
    assert.deepEqual(restored.history.conversations.find(c => c.id === 'fixture-chat-one').workspaceBinding, selectedBinding);
    assert.equal(restored.history.conversations.find(c => c.id === 'fixture-chat-one').sessionId, 'fixture-native-one');
    assert.equal(restored.history.conversations.find(c => c.id === 'fixture-chat-two').partnerRootGrantId, 'fixture-A');
    assert.equal(restored.defaults.cwd.grantId, 'fixture-A');
    const result = { profile: 'autotest', realMainPreloadUi: true, restarted: true, sameThread: true, otherChatPreserved: true,
      partnerDefaultPreserved: true, nativeCliInvoked: false, modelRequests: 0, installerBuilt: false };
    await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, evidence }));
  } finally { for (const { browser } of launches) await browser.close().catch(() => undefined); }
});
