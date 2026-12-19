/* global window */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { build, loadConfigFromFile } from 'vite';
import { chromium } from 'playwright-core';
import {
  autoTestEvidence,
  autoTestOutput,
  createTestNetServer,
  runAutoTest,
  spawnTestProcess,
} from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const require = createRequire(import.meta.url),
    root = process.cwd();
  const {
    default: Config,
  } = require('@electron-forge/plugin-vite/dist/ViteConfig.js');
  const loaded = await loadConfigFromFile(
    { command: 'build', mode: 'production' },
    path.join(root, 'forge.config.ts'),
  );
  const plugin = loaded.config.plugins.find((p) => p.name === 'vite');
  assert.ok(plugin);
  const generator = new Config(plugin.config, root, true),
    output = autoTestOutput();
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(
    path.join(output, 'package.json'),
    JSON.stringify({
      name: 'asterium-qq-smoke',
      version: '0.0.0',
      main: '.vite/build/main.js',
    }),
  );
  for (const config of await generator.getBuildConfigs())
    await build({
      ...config,
      logLevel: 'error',
      build: {
        ...config.build,
        outDir: path.join(output, '.vite/build'),
        emptyOutDir: false,
      },
    });
  for (const config of await generator.getRendererConfig())
    await build({
      ...config,
      logLevel: 'error',
      build: {
        ...config.build,
        outDir: path.join(output, '.vite/renderer/main_window'),
        emptyOutDir: false,
      },
    });
  const userData = await fs.mkdtemp(
    path.join(os.tmpdir(), 'asterium-qq-desktop-'),
  );
  const server = createTestNetServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  const child = spawnTestProcess(
    require('electron'),
    [
      output,
      '--asterium-profile=autotest',
      `--user-data-dir=${userData}`,
      `--remote-debugging-port=${port}`,
    ],
    {
      cwd: output,
      windowsHide: true,
      env: { ...process.env, ASTERIUM_STARTUP_SMOKE: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let diagnostic = '';
  child.stderr.on('data', (b) => {
    diagnostic = (diagnostic + b).slice(-8000);
  });
  let browser;
  try {
    const until = Date.now() + 25_000;
    for (;;) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        break;
      } catch (error) {
        if (Date.now() >= until || child.exitCode !== null)
          throw new Error('Fresh desktop did not start: ' + diagnostic, {
            cause: error,
          });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    const context = browser.contexts()[0];
    let page;
    for (let tries = 0; tries < 100; tries++) {
      page = context
        .pages()
        .find(
          (p) =>
            !p.url().includes('startup.html') && p.url().includes('index.html'),
        );
      if (page) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(page);
    await page
      .getByRole('button', { name: '伙伴能力中心', exact: true })
      .waitFor();
    const defaults = await page.evaluate(async () => ({
      qq: await window.asteriumQQ.get(),
      environment: await window.asteriumEnvironment.get(),
    }));
    assert.equal(defaults.environment.profile, 'autotest');
    assert.equal(defaults.qq.backgroundEnabled, false);
    assert.deepEqual(defaults.qq.accounts, []);
    assert.deepEqual(defaults.qq.jobs, []);
    assert.equal(
      defaults.environment.userDataDirectory.toLowerCase(),
      userData.toLowerCase(),
    );
    const invalid = await page.evaluate(async () => {
      try {
        await window.asteriumQQ.save({ secret: 'synthetic-draft' });
        return false;
      } catch (e) {
        return (
          !String(e).includes('synthetic-draft') &&
          String(e).includes('QQ 操作未完成')
        );
      }
    });
    assert.equal(invalid, true);
    await page
      .getByRole('button', { name: '伙伴能力中心', exact: true })
      .click();
    await page.getByRole('button', { name: 'QQ', exact: true }).click();
    await page.getByLabel('连接名称', { exact: true }).fill('合成连接');
    await page.getByRole('button', { name: '保存并连接', exact: true }).click();
    const validation = page.locator('.qq-editor [data-feedback="warning"]');
    await validation.waitFor();
    assert.equal(await validation.getAttribute('role'), 'status');
    assert.equal(await validation.textContent(), '请填写机器人 AppID。');
    assert.equal(
      await page.getByLabel('连接名称', { exact: true }).inputValue(),
      '合成连接',
    );
    await assert.rejects(fs.stat(path.join(userData, 'qq-jobs.v1.sqlite')), {
      code: 'ENOENT',
    });
    const evidence = autoTestEvidence('qq-desktop');
    await page.screenshot({ path: path.join(evidence, 'fresh-desktop.png') });
    const result = {
      profile: 'autotest',
      qqApi: true,
      senderAndInputValidated: true,
      emptyProfileNoQQWorker: true,
      isolated: true,
      nativeCliInvoked: false,
      realQQConnected: false,
      installerBuilt: false,
    };
    await fs.writeFile(
      path.join(evidence, 'result.json'),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify({ evidence, ...result }));
  } finally {
    await browser?.close();
  }
});
