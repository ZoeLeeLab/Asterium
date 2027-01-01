/* global window, document, indexedDB */
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { runAutoTest, createTestViteServer, launchTestBrowser, autoTestEvidence } from './helpers/autoTest.mjs';

// Exercise the real composer and streaming renderer with an isolated synthetic API bridge.
await runAutoTest(async () => {
  const output = autoTestEvidence('partner-creations');
  const server = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  const state = createTestState();
  const partner = state.partners.find(p => p.sourceMode === 'api_partner');
  Object.assign(partner, { isPrototype: false, configured: true, credentialRef: 'synthetic-credential', primaryWorkspaceGrantId: 'synthetic-root' });
  const conversation = { ...state.conversations[0], partnerId: partner.id, messages: [], title: '月光邮局' };
  state.conversations = [conversation, { ...conversation, id: 'other-chat', title: '另一段对话' }];
  state.activePartnerId = partner.id;
  state.activeConversationId = conversation.id;
  const browser = await launchTestBrowser(chromium, { headless: true, executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1536, height: 1024 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(60000);
  try {
    await page.addInitScript(initial => {
      if (!localStorage.getItem('asterium.prototype.v7')) localStorage.setItem('asterium.prototype.v7', JSON.stringify(initial));
      let listener;
      window.sent = [];
      window.asteriumAgents = {
        onEvent: fn => { listener = fn; return () => { listener = undefined; }; },
        sendApiMessage: async (_, command) => {
          window.sent.push(command);
          const { partnerId, conversationId, clientMessageId, connectionSource } = command;
          const runId = 'synthetic-' + window.sent.length, sessionId = 'fixture-session';
          let sequence = 0;
          const emit = (type, data = {}) => listener({ protocolVersion: 2, partnerId, conversationId, clientMessageId, connectionSource,
            sessionId, runId, eventId: runId + '-' + (++sequence), sequence, occurredAt: new Date().toISOString(), type, ...data });
          const card = { blocks: [{ text: '月亮上搬来了一位新邻居，快来摸摸它的耳朵吧。', icon: '💌', bg: '#edeaff', ink: '#514671', shape: 'note', sign: '月光邮局 ✧' }],
            columns: [{ text: '住址\n月亮背面' }, { text: '最喜欢\n胡萝卜尖' }],
            title: '月亮上的小兔子', scene: 'moon', text: '小兔子好像认出了你的脚步声。', meters: [{ name: '饱腹值', value: 55, color: '#e4a466' }, { name: '快乐值', value: 70, color: '#d986ac' }],
            buttons: [{ label: '🥕 喂一口', say: '咔嚓！它把最甜的胡萝卜尖留给了你。', change: [15, 0] }, { label: '♡ 摸耳朵', say: '它又把另一只耳朵递了过来。', change: [0, 12] }, { label: '✧ 收集星光', say: '口袋里有 {n} 颗星砂啦。', change: [-10, 18] }] };
          const block = '```asterium\n' + JSON.stringify(card) + '\n```';
          setTimeout(() => {
            emit('session.bound', { isNew: true });
            emit('message.accepted');
            emit('text.delta', { text: block.slice(0,80) });
            window.finish = () => {
              emit('text.delta', { text: block.slice(80) + '\n\n' + block });
              emit('run.completed', { finishReason: 'end_turn' });
            };
          }, 50);
          return { runId, sessionId };
        },
      };
    }, state);
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/#/chat', { waitUntil: 'networkidle' });
    const input = page.locator('form.composer textarea').first();
    const message = '好想去月亮上住一晚呀';
    await input.fill(message);
    await page.locator('form.composer .composer-submit').click();
    await page.getByText('正在准备卡片…').waitFor();
    assert.equal(await page.locator('.partner-creation').count(), 0);
    const [sent] = await page.evaluate(() => window.sent);
    assert.equal(sent.sourceMessage.content, message);
    assert.equal(sent.content.text, message);
    assert.equal(sent.replyFormat, 'asterium');
    await page.evaluate(() => window.finish());
    const cards = page.locator('.partner-creation');
    const feed = cards.first().getByRole('button', { name: /喂一口/ });
    await feed.click();
    const columns = cards.first().locator('.creation-columns .creation-note');
    assert.equal(await columns.count(), 2);
    assert.ok(await columns.evaluateAll(([left, right]) => left.offsetTop === right.offsetTop && left.offsetLeft < right.offsetLeft));
    await cards.first().getByText('70/100', { exact: true }).first().waitFor();
    await cards.last().getByText('55/100').waitFor();
    await cards.first().getByRole('button', { name: /摸耳朵/ }).click();
    await cards.first().getByText('82/100').waitFor();
    await cards.first().screenshot({ path: path.join(output,'moon.png') });
    await cards.first().getByRole('button', { name: /收集星光/ }).click();
    await cards.first().getByText('60/100').waitFor();
    assert.equal(await page.evaluate(() => window.sent.length), 1);
    await page.getByRole('button', { name: '另一段对话', exact: true }).click();
    await cards.first().waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '月光邮局', exact: true }).click();
    await cards.first().getByText('60/100').waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await cards.first().getByText('60/100').waitFor();
    await cards.last().getByText('55/100').waitFor();
    await cards.first().getByRole('button', { name: '重新开始' }).click();
    await cards.first().getByText('55/100').waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });
    assert.ok(await cards.evaluateAll(nodes => nodes.length === 2 && nodes.every(el => el.scrollWidth <= el.clientWidth + 1)));
    await page.getByRole('button', { name: /切换主题/ }).click();
    await feed.click();
    await cards.first().getByRole('button', { name: /摸耳朵/ }).click();
    await cards.first().getByText('82/100').waitFor();
    await cards.first().getByRole('button', { name: /收集星光/ }).click();
    await cards.first().getByText('60/100').waitFor();
    await page.setViewportSize({ width: 1536, height: 1024 });
    await cards.first().evaluate(el => el.scrollIntoView({ block: 'center' }));
    await cards.first().screenshot({ path: path.join(output,'moon-dark.png') });
    await page.getByRole('button', { name: '月光邮局', exact: true }).hover();
    await page.getByRole('button', { name: '归档对话 月光邮局' }).click();
    await page.getByRole('dialog', { name: '归档这段对话？' }).getByRole('button', { name: '确认归档' }).click();
    await cards.first().waitFor({ state: 'detached' });
    const progressCount = () => page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('asterium.chat.creations', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const count = request.result.transaction('progress').objectStore('progress').count();
        count.onsuccess = () => { request.result.close(); resolve(count.result); };
        count.onerror = () => reject(count.error);
      };
    }));
    assert.equal(await progressCount(), 1);
    await page.evaluate(() => { window.location.hash = '/settings'; });
    await page.locator('.settings-nav-group button').filter({ hasText: '归档' }).click();
    await page.locator('.archive-conversation-list .archive-delete-button').click();
    await page.getByRole('dialog', { name: '永久删除归档对话？' }).getByRole('button', { name: '永久删除' }).click();
    await page.getByText('还没有归档单聊').waitFor();
    assert.equal(await progressCount(), 0);
    assert.deepEqual(errors, []);
    console.log('Synthetic API reply, local actions, per-card isolation, switching and reload passed', output);
  } catch (error) {
    console.log(errors, await page.evaluate(() => document.body.innerText.slice(-650)));
    throw error;
  } finally { await browser.close(); }
});
