/* global window */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import electronPath from 'electron';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { autoTestOutput, createTestNetServer, createTestViteServer, runAutoTest, spawnTestProcess } from './helpers/autoTest.mjs';

const execute = promisify(execFile);
const stateKey = 'asterium.prototype.v7';
await runAutoTest(async () => {
  const output = autoTestOutput();
  const profile = path.join(output, 'profile');
  const appDirectory = path.join(output, 'app');
  const renderer = path.join(output, 'renderer');
  await mkdir(profile, { recursive: true });
  await mkdir(appDirectory, { recursive: true });
  const loader = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  const { createTestState } = await loader.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  const fixture = createTestState();
  await loader.close();
  const conversationId = fixture.activeConversationId;
  const original = fixture.conversations.find(chat => chat.id === conversationId);
  const savedText = original.messages[0].content;
  const savedNote = '独立资料里的合成私有标注。';
  const largeOutput = 'x'.repeat(65_535) + '星😀'.repeat(2_000) + '合成工具输出结尾';
  const legacyFile = path.join(profile, 'single-chat-messages.v1.json');
  const projected = {
    version: 1,
    conversations: {
      [conversationId]: {
        conversationId, partnerId: original.partnerId,
        messages: [{ messageId: 'main-projection-only', authorId: original.partnerId, authorType: 'partner', content: '旧投影补回记录', createdAt: '10:33' }],
      },
    },
  };
  const legacyBytes = JSON.stringify(projected);
  await writeFile(legacyFile, legacyBytes);
  await writeFile(path.join(profile, '.asterium-profile.v1.json'), JSON.stringify({ version: 1, profile: 'autotest' }));

  const rendererConfig = { configFile: 'vite.renderer.config.ts', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir: renderer } };
  await build(rendererConfig);
  let starts = 0;
  const server = await preview({
    ...rendererConfig,
    preview: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'synthetic-beta-storage',
      configurePreviewServer(instance) {
        instance.middlewares.use((request, response, next) => {
          if (request.url !== '/') { next(); return; }
          const source = starts++ === 0 ? JSON.stringify(fixture) : '{"stale":true}';
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.end('<!doctype html><script>localStorage.setItem(' + JSON.stringify(stateKey) + ','
            + JSON.stringify(source).replaceAll('<', '\\u003c') + ');location.replace("/index.html#/chat");</script>');
        });
      },
    }],
  });
  const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
  try {
    const external = ['electron', ...builtinModules, /^node:/];
    for (const [entry, name] of [['src/main/main.ts', 'main.js'], ['src/preload/preload.ts', 'preload.js'], ['src/preload/startupPreload.ts', 'startupPreload.js']]) {
      await build({
        configFile: false, logLevel: 'error', cacheDir: autoTestOutput(),
        define: { MAIN_WINDOW_VITE_DEV_SERVER_URL: JSON.stringify(url), MAIN_WINDOW_VITE_NAME: '"main_window"' },
        build: {
          target: 'node22', outDir: appDirectory, emptyOutDir: false, minify: false,
          lib: { entry: path.resolve(entry), formats: ['cjs'], fileName: () => name }, rollupOptions: { external },
        },
      });
    }
    await writeFile(path.join(appDirectory, 'package.json'), JSON.stringify({ name: 'asterium-history-smoke', version: '0.0.0', main: 'main.js' }));

    const launch = async () => {
      const port = await reservePort();
      const child = spawnTestProcess(electronPath, [
        appDirectory, '--asterium-profile=autotest', '--user-data-dir=' + profile,
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port,
      ], { cwd: appDirectory, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
      const endpoint = 'http://127.0.0.1:' + port;
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null) throw new Error('Isolated Electron exited: ' + stderr);
        if (await fetch(endpoint + '/json/version').then(response => response.ok, () => false)) {
          const browser = await chromium.connectOverCDP(endpoint);
          const context = browser.contexts()[0];
          const mainDeadline = Date.now() + 15_000;
          let page;
          while (Date.now() < mainDeadline) {
            page = context.pages().find(candidate => !candidate.isClosed() && candidate.url().includes('/index.html'));
            if (page) break;
            await new Promise(resolve => setTimeout(resolve, 60));
          }
          if (!page) throw new Error('Isolated Electron main page did not open: ' + stderr);
          try {
            await page.getByLabel('主要页面').waitFor({ timeout: 15_000 });
            return { child, browser, page };
          } catch (error) {
            const alert = await page.getByRole('alert').first().textContent({ timeout: 500 }).catch(() => '');
            throw new Error('Isolated Electron UI unavailable at ' + page.url() + ': ' + (alert || stderr), { cause: error });
          }
        }
        await new Promise(resolve => setTimeout(resolve, 60));
      }
      throw new Error('Isolated Electron did not start: ' + stderr);
    };
    const first = await launch();
    let generation;
    let outputId;
    try {
      await first.page.getByText('旧投影补回记录', { exact: true }).waitFor();
      assert.deepEqual(await first.page.evaluate(async () => (await window.asteriumFeatherBox.list()).entries), []);
      const favoriteMessage = first.page.locator('#chat-message-' + original.messages[0].id);
      await favoriteMessage.hover();
      await favoriteMessage.getByRole('button', { name: '收藏', exact: true }).click();
      await first.page.getByText('已收入片羽匣', { exact: true }).waitFor();
      const saved = JSON.parse(await readFile(path.join(profile, 'AsteriumData', 'feather-box.v1.json'), 'utf8'));
      assert.equal(saved.entries[0].text, savedText);
      assert.equal(saved.entries[0].author.id, original.partnerId);
      await first.page.evaluate(async entry => {
        await window.asteriumFeatherBox.categorize({ kind: 'assign', entryId: entry.id, categoryId: 'warm-moments' });
      }, saved.entries[0]);
      await first.page.getByRole('button', { name: '片羽匣', exact: true }).click();
      const box = first.page.getByRole('dialog', { name: '片羽匣' });
      await box.getByRole('button', { name: '添加标注' }).click();
      await box.getByRole('textbox', { name: '我的标注' }).fill(savedNote);
      await box.getByRole('button', { name: '保存标注' }).click();
      await box.getByText(savedNote, { exact: true }).waitFor();
      await box.getByRole('button', { name: '关闭', exact: true }).click();
      const snapshot = await first.page.evaluate(() => window.asteriumConversations.openHistory());
      assert.ok(!JSON.stringify(snapshot).includes(savedNote));
      generation = snapshot.generation;
      assert.equal(snapshot.conversations.find(chat => chat.id === conversationId).messages[0].id, original.messages[0].id);
      const pageAndSearch = await first.page.evaluate(async id => {
        const bridge = window.asteriumConversations;
        return {
          page: await bridge.readHistoryPage({ conversationId: id, around: 'main-projection-only' }),
          search: await bridge.searchHistory({ conversationId: id, query: '投影补回' }),
        };
      }, conversationId);
      assert.ok(pageAndSearch.page.messages.some(message => message.id === 'main-projection-only'));
      assert.deepEqual(pageAndSearch.search.messageIds, ['main-projection-only']);
      const editor = first.page.getByRole('textbox', { name: /给 测试伙伴 A 发送消息/ });
      await editor.fill('强退前已保存的合成消息');
      await first.page.getByRole('button', { name: '发送', exact: true }).click();
      await first.page.getByText('强退前已保存的合成消息', { exact: true }).waitFor();
      const disk = await first.page.evaluate(() => window.asteriumConversations.openHistory());
      assert.ok(disk.conversations.find(chat => chat.id === conversationId).messages.some(message => message.content === '强退前已保存的合成消息'));
      assert.equal(await readFile(legacyFile, 'utf8'), legacyBytes);
      outputId = await first.page.evaluate(async ({ conversationId, generation, detail, partnerId }) => {
        const bridge = window.asteriumConversations;
        await bridge.writeHistory({ generation, changes: [{ conversationId, remove: [], upsert: [{
          id: 'fixture-tool-output', content: '合成大工具输出', authorId: partnerId, createdAt: '10:34',
          timeline: [{ id: 'fixture-tool', sequence: 1, kind: 'tool', toolCallId: 'fixture-tool', summary: '合成工具', state: 'success', detail }],
        }] }] });
        const page = await bridge.readHistoryPage({ conversationId, around: 'fixture-tool-output' });
        return page.messages.find(message => message.id === 'fixture-tool-output').timeline[0].detailRef.id;
      }, { conversationId, generation, detail: largeOutput, partnerId: original.partnerId });
      assert.match(outputId, /^[a-f0-9]{64}$/);
      const stale = await first.page.evaluate(() => window.asteriumConversations.migrateHistory({ stale: true }));
      assert.equal(stale.generation, generation);
    } finally {
      await stopElectron(first);
    }

    const staleProjection = JSON.stringify({ version: 1, conversations: {} });
    await writeFile(legacyFile, staleProjection);
    const second = await launch();
    try {
      await second.page.getByText('强退前已保存的合成消息', { exact: true }).waitFor();
      await second.page.getByRole('button', { name: '片羽匣', exact: true }).click();
      const box = second.page.getByRole('dialog', { name: '片羽匣' });
      await box.getByText(savedText, { exact: true }).waitFor();
      await box.getByText(savedNote, { exact: true }).waitFor();
      assert.equal(await box.getByRole('combobox', { name: '纸笺分类' }).inputValue(), 'warm-moments');
      await box.getByRole('button', { name: /^打开纸笺/ }).click();
      const fullPaper = box.getByRole('region', { name: '纸笺全文' });
      const card = fullPaper.getByRole('article');
      await card.getByRole('button', { name: '删除收藏' }).click();
      await card.getByRole('button', { name: '确认删除' }).click();
      await box.getByText(/还没有收藏/).waitFor();
      await box.getByRole('button', { name: '关闭', exact: true }).click();
      const old = await second.page.evaluate(key => localStorage.getItem(key), stateKey);
      assert.equal(old, '{"stale":true}');
      const active = await second.page.evaluate(() => window.asteriumConversations.openHistory());
      assert.equal(active.generation, generation);
      assert.ok(active.conversations.find(chat => chat.id === conversationId).messages.some(message => message.id === 'main-projection-only'));
      assert.ok(active.conversations.find(chat => chat.id === conversationId).messages.some(message => message.content === savedText));
      assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'AsteriumData', 'feather-box.v1.json'), 'utf8')).entries, []);
      assert.equal(await readFile(legacyFile, 'utf8'), staleProjection);
      const recovered = await second.page.evaluate(async ({ conversationId, outputId }) => {
        const bridge = window.asteriumConversations;
        const first = await bridge.readToolOutput({ conversationId, outputId });
        const next = await bridge.readToolOutput({ conversationId, outputId, offset: first.nextOffset });
        const invalid = await bridge.readToolOutput({ conversationId, outputId: '../manifest' }).then(() => false, () => true);
        return { text: first.text + next.text, nextOffset: first.nextOffset, invalid };
      }, { conversationId, outputId });
      assert.equal(recovered.text, largeOutput);
      assert.equal(recovered.nextOffset, 65_535);
      assert.equal(recovered.invalid, true);
      console.log('Isolated Electron recovered the same migration generation, messages, paged tool output and private Feather Box notes after forced exit.');
    } finally {
      await stopElectron(second);
    }
  } finally {
    await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  }
});

async function stopElectron({ child, browser }) {
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    if (process.platform === 'win32') await execute('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill('SIGKILL');
    await exit;
  }
  await browser.close();
}

async function reservePort() {
  const server = createTestNetServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
