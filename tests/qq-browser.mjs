/* global window, getComputedStyle */
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import {
  autoTestEvidence,
  createTestViteServer,
  launchTestBrowser,
  runAutoTest,
} from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const server = await createTestViteServer({
    configFile: 'vite.renderer.config.ts',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const { createTestState } = await server.ssrLoadModule(
    path.resolve('tests/fixtures/applicationState.ts'),
  );
  const fixture = createTestState();
  fixture.partners = fixture.partners.map((p) => ({
    ...p,
    isPrototype: false,
  }));
  const browser = await launchTestBrowser(chromium, {
    headless: true,
    executablePath:
      process.env.ASTERIUM_BROWSER_EXE ??
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  });
  const evidence = autoTestEvidence('qq-browser'),
    errors = [],
    layouts = [];
  try {
    for (const mode of ['light', 'dark']) {
      const page = await browser.newPage({
        viewport: { width: 2560, height: 1440 },
        reducedMotion: 'reduce',
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(
        ({ fixture, mode }) => {
          localStorage.setItem(
            'asterium.prototype.v7',
            JSON.stringify(fixture),
          );
          localStorage.setItem(
            'asterium.appearance.v1',
            JSON.stringify({ mode, theme: 'asterium' }),
          );
          const target = {
            partnerId: fixture.partners[0].id,
            conversationId: 'synthetic-chat',
            nativeThreadId: 'synthetic-thread',
            sourceMode: 'local_cli',
            bindingGeneration: 1,
            workspaceSignature: 'a'.repeat(64),
          };
          let view = {
            accounts: [],
            targets: [
              { target, label: '测试伙伴 A · 合成对话', available: true },
            ],
            statuses: {},
            jobs: [],
            backgroundEnabled: true,
          };
          window.fixtureQQFail = true;
          window.asteriumQQ = {
            get: async () => structuredClone(view),
            onChanged: () => () => {},
            onActivity: () => () => {},
            save: async (input) => {
              if (window.fixtureQQFail) throw Error('合成保存失败，请重试。');
              const { secret, ...rest } = input;
              void secret;
              const account = {
                ...rest,
                id: input.id ?? 'synthetic-bot',
                revision: (input.revision ?? 0) + 1,
                configured: true,
                paired: false,
              };
              view.accounts = [account];
              view.statuses[account.id] = { state: 'connected' };
              return structuredClone(view);
            },
            pair: async () => ({
              code: 'AST-SYNTHETIC',
              expiresAt: new Date(Date.now() + 600000).toISOString(),
            }),
            accountAction: async (input) => {
              if (input.action === 'remove') view.accounts = [];
              return structuredClone(view);
            },
            jobAction: async () => structuredClone(view),
          };
        },
        { fixture, mode },
      );
      await page.goto(
        `http://127.0.0.1:${server.httpServer.address().port}/#/chat`,
        { waitUntil: 'domcontentloaded', timeout: 90000 },
      );
      await page
        .getByRole('button', { name: '伙伴能力中心', exact: true })
        .click();
      await page.getByRole('button', { name: 'QQ', exact: true }).click();
      await page
        .getByLabel('连接名称', { exact: true })
        .fill('合成小伙伴的 QQ');
      await page.getByLabel('机器人 AppID', { exact: true }).fill('111111111');
      await page
        .getByLabel('AppSecret', { exact: false })
        .fill('synthetic-qq-secret');
      await page
        .getByLabel('继续聊天的伙伴与窗口')
        .selectOption({ label: '测试伙伴 A · 合成对话' });
      await page
        .getByRole('button', { name: '保存并连接', exact: true })
        .click();
      await page
        .getByRole('alert')
        .filter({ hasText: '合成保存失败' })
        .waitFor();
      assert.equal(
        await page.getByLabel('AppSecret', { exact: false }).inputValue(),
        'synthetic-qq-secret',
      );
      await page.evaluate(() => {
        window.fixtureQQFail = false;
      });
      await page
        .getByRole('button', { name: '保存并连接', exact: true })
        .click();
      await page
        .getByRole('button', { name: '生成绑定口令', exact: true })
        .click();
      await page.getByText('/绑定 AST-SYNTHETIC', { exact: true }).waitFor();
      assert.equal(
        await page.getByLabel('AppSecret', { exact: false }).inputValue(),
        '',
      );
      for (const width of [2560, 1200]) {
        await page.setViewportSize({ width, height: 1440 });
        const metrics = await page.locator('.qq-settings').evaluate((e) => ({
          client: e.clientWidth,
          scroll: e.scrollWidth,
          checkboxes: e.querySelectorAll(
            'input[type=checkbox]:not([role=switch])',
          ).length,
          heights: [
            ...e.querySelectorAll('input:not([type=checkbox]),select'),
          ].map((x) => Math.round(x.getBoundingClientRect().height)),
          background: getComputedStyle(e.querySelector('.qq-panel'))
            .backgroundColor,
        }));
        assert.ok(metrics.scroll <= metrics.client + 1);
        assert.equal(metrics.checkboxes, 0);
        assert.ok(metrics.heights.every((h) => h === 40));
        layouts.push({ mode, width, ...metrics });
        await page.screenshot({
          path: path.join(evidence, `${mode}-${width}.png`),
          fullPage: true,
        });
      }
      await page
        .getByLabel('连接名称', { exact: true })
        .fill('未保存的合成修改');
      await page
        .getByRole('button', { name: '添加机器人', exact: true })
        .click();
      await page.getByRole('dialog', { name: '放弃未保存的修改？' }).waitFor();
      await page.getByRole('button', { name: '取消', exact: true }).click();
      assert.equal(
        await page.getByLabel('连接名称', { exact: true }).inputValue(),
        '未保存的合成修改',
      );
      await page
        .getByRole('button', { name: '返回能力中心', exact: true })
        .click();
      await page.getByRole('dialog').waitFor();
      await page.getByRole('button', { name: '继续编辑', exact: true }).click();
      await page.close();
    }
    assert.deepEqual(errors, []);
    await writeFile(
      path.join(evidence, 'result.json'),
      JSON.stringify(
        {
          layouts,
          errors,
          realQQConnected: false,
          modes: ['light', 'dark'],
          draftPreserved: true,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({ evidence, layouts, errors, realQQConnected: false }),
    );
  } finally {
    await browser.close();
    await server.close();
  }
});
