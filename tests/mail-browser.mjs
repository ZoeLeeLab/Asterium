/* global window, getComputedStyle */
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { autoTestEvidence, createTestViteServer, launchTestBrowser, runAutoTest } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const server = await createTestViteServer({
    configFile: 'vite.renderer.config.ts',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const { createTestState } = await server.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  const fixture = createTestState();
  fixture.partners = fixture.partners.map((p) => ({ ...p, isPrototype: false }));
  const browser = await launchTestBrowser(chromium, {
    headless: true,
    executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  });
  const evidence = autoTestEvidence('mail-browser'),
    layouts = [],
    errors = [];
  try {
    for (const mode of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, reducedMotion: 'reduce' });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(
        ({ fixture, mode }) => {
          localStorage.setItem('asterium.prototype.v7', JSON.stringify(fixture));
          localStorage.setItem('asterium.appearance.v1', JSON.stringify({ mode, theme: 'asterium' }));
          const partnerId = fixture.partners[0].id;
          const account = {
            id: 'synthetic-mail-qq',
            revision: 1,
            provider: 'qq',
            email: 'fixture-qq-mail@qq.com',
            enabled: true,
            configured: true,
            status: 'ready',
            partnerIds: [partnerId],
          };
          let state = {
            accounts: [
              account,
              { ...account, id: 'synthetic-mail-163', provider: 'netease163', email: 'fixture-163-mail@163.com' },
            ],
            briefings: [],
            jobs: [],
            backgroundEnabled: true,
            targets: [
              {
                label: '测试伙伴 A · 测试对话',
                available: true,
                target: {
                  partnerId,
                  conversationId: 'synthetic-chat',
                  nativeThreadId: 'synthetic-thread',
                  sourceMode: 'local_cli',
                  bindingGeneration: 1,
                },
              },
            ],
          };
          window.fixtureMailActions = [];
          const listeners = new Set();
          window.fixtureMailNotify = () => {
            for (const listener of listeners) listener();
          };
          window.asteriumMail = {
            get: async () => structuredClone(state),
            onChanged: (listener) => {
              listeners.add(listener);
              return () => listeners.delete(listener);
            },
            testAccount: async () => ({ ok: true, message: '合成连接检测成功' }),
            saveAccount: async (input) => {
              window.fixtureMailActions.push('save-account');
              const { secret, ...account } = input;
              void secret;
              state.accounts = state.accounts.map((a) =>
                a.id === account.id ? { ...a, ...account, revision: a.revision + 1 } : a,
              );
              return structuredClone(state);
            },
            saveSetup: async (input) => {
              window.fixtureMailActions.push('save-setup');
              const { secret, ...account } = input.account;
              void secret;
              state.accounts = state.accounts.map((a) =>
                a.id === account.id ? { ...a, ...account, revision: a.revision + 1 } : a,
              );
              const old = state.briefings.find((p) => p.accountIds.includes(account.id));
              state.briefings = state.briefings.filter((p) => !p.accountIds.includes(account.id));
              if (input.reminder) state.briefings.push(
                    {
                      id: 'synthetic-plan-' + account.id,
                      revision: (old?.revision ?? 0) + 1,
                      automationId: 'synthetic-automation',
                      accountIds: [account.id],
                      target: input.reminder.target,
                      times: input.reminder.times,
                      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                      enabled: true,
                      consent: true,
                    },
                  );
              return structuredClone(state);
            },
            checkNow: async () => {
              window.fixtureMailActions.push('check');
              state.jobs = [
                {
                  id: 'synthetic-job',
                  planId: 'synthetic-plan',
                  state: 'prepared',
                  count: 2,
                  remaining: 0,
                  createdAt: new Date().toISOString(),
                },
              ];
              return structuredClone(state);
            },
            search: async () => ({
              messages: [
                {
                  messageId: '100:11',
                  uid: 11,
                  uidValidity: '100',
                  subject: '周末一起去看展吗？',
                  from: '测试朋友 <friend@example.invalid>',
                  date: new Date().toISOString(),
                  unread: true,
                  size: 300,
                },
              ],
            }),
            read: async () => ({
              messageId: '100:11',
              uid: 11,
              uidValidity: '100',
              subject: '周末一起去看展吗？',
              from: '测试朋友 <friend@example.invalid>',
              date: new Date().toISOString(),
              unread: true,
              size: 300,
              text: '这是一封合成邮件。\n周末有个新展览，要不要一起去看看？',
              totalCharacters: 50,
              attachments: [],
              truncated: false,
            }),
            removeAccount: async () => {
              throw Error('not used in layout check');
            },
            removeBriefing: async () => {
              state.briefings = [];
              return structuredClone(state);
            },
            resyncAccount: async () => structuredClone(state),
            controlJob: async () => structuredClone(state),
          };
        },
        { fixture, mode },
      );
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/#/chat`);
      await page.getByRole('button', { name: '伙伴能力中心', exact: true }).click();
      await page.getByRole('button', { name: '邮箱', exact: true }).click();
      await page.getByRole('button', { name: /fixture-qq-mail@qq.com/ }).click();
      assert.equal(await page.getByText('你的邮箱，你来授权。', { exact: false }).count(), 0);
      assert.equal(await page.getByText('查看收件箱', { exact: true }).count(), 0);
      assert.equal(await page.getByRole('switch', { name: /允许伙伴分析邮件|开启定时简报/ }).count(), 0);
      await page.getByLabel('接收消息窗口').selectOption({ label: '测试伙伴 A · 测试对话' });
      assert.equal(await page.getByLabel('提醒时间 1').inputValue(), '09:00');
      assert.equal(await page.getByLabel('时区', { exact: true }).count(), 0);
      await page.getByRole('button', { name: '保存更改', exact: true }).click();
      await page.getByText('邮箱和邮件提醒已保存', { exact: false }).waitFor();
      await page.getByRole('button', { name: /fixture-163-mail@163.com/ }).click();
      await page.getByLabel('接收消息窗口').selectOption({ label: '测试伙伴 A · 测试对话' });
      await page.getByLabel('提醒时间 1').fill('10:00');
      await page.getByRole('button', { name: '保存更改', exact: true }).click();
      await page.getByText('邮箱和邮件提醒已保存', { exact: false }).waitFor();
      await page.getByRole('button', { name: /fixture-qq-mail@qq.com/ }).click();
      assert.equal(await page.getByLabel('提醒时间 1').inputValue(), '09:00');
      await page.getByRole('button', { name: /fixture-163-mail@163.com/ }).click();
      assert.equal(await page.getByLabel('提醒时间 1').inputValue(), '10:00');
      for (const width of [2560, 1200]) {
        await page.setViewportSize({ width, height: 1440 });
        const metrics = await page.locator('.mail-settings').evaluate((element) => ({
          client: element.clientWidth,
          scroll: element.scrollWidth,
          checkboxCount: element.querySelectorAll('input[type=checkbox]:not([role=switch])').length,
          controlHeights: [...element.querySelectorAll('input:not([type=checkbox]):not([type=radio]),select')].map(
            (e) => Math.round(e.getBoundingClientRect().height),
          ),
          background: getComputedStyle(element.querySelector('.mail-account-content')).backgroundColor,
          targetTop: element.querySelector('.mail-reminder-target select').getBoundingClientRect().top,
          timeTop: element.querySelector('.mail-times input').getBoundingClientRect().top,
          partnerCenter: (() => {
            const rect = element.querySelector('.mail-partner-row .switch-control').getBoundingClientRect();
            return rect.top + rect.height / 2;
          })(),
        }));
        assert.ok(metrics.scroll <= metrics.client + 1, JSON.stringify(metrics));
        if (width === 2560) {
          assert.ok(metrics.client > 1600, 'Email account/detail layout must use the available settings width');
          assert.ok(
            Math.abs(metrics.targetTop - metrics.timeTop) <= 1,
            'Receive window and reminder times should share one row',
          );
          assert.ok(
            Math.abs(metrics.partnerCenter - (metrics.targetTop + 20)) <= 1,
            'Partner, window and time controls should align at their centers: ' + JSON.stringify(metrics),
          );
        }
        assert.equal(metrics.checkboxCount, 0);
        assert.ok(metrics.controlHeights.every((h) => h === 40));
        assert.notEqual(metrics.background, 'rgba(0, 0, 0, 0)');
        layouts.push({ mode, width, ...metrics });
        await page.screenshot({ path: path.join(evidence, `${mode}-${width}.png`), fullPage: true });
      }
      await page.getByLabel('客户端授权码').fill('synthetic-draft');
      await page.getByRole('button', { name: '返回能力中心', exact: true }).click();
      await page.getByRole('dialog', { name: /放弃/ }).waitFor();
      await page.getByRole('button', { name: '继续编辑', exact: true }).click();
      assert.equal(await page.getByLabel('客户端授权码').inputValue(), 'synthetic-draft');
      // Status subscriptions never reset account drafts or pull credentials back from the host.
      await page.evaluate(() => {
        for (let i = 0; i < 100; i++) window.fixtureMailNotify();
      });
      assert.equal(await page.getByLabel('客户端授权码').inputValue(), 'synthetic-draft');
      assert.deepEqual(await page.evaluate(() => window.fixtureMailActions), ['save-setup', 'save-setup']);
      await page.close();
    }
    assert.deepEqual(errors, []);
    await writeFile(path.join(evidence, 'results.json'), JSON.stringify({ layouts, errors }, null, 2));
    console.log(JSON.stringify({ evidence, layouts, errors }));
  } finally {
    await browser.close();
    await server.close();
  }
});
