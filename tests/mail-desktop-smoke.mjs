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
  const { default: Config } = require('@electron-forge/plugin-vite/dist/ViteConfig.js');
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, path.join(root, 'forge.config.ts'));
  const plugin = loaded.config.plugins.find((p) => p.name === 'vite');
  assert.ok(plugin);
  const generator = new Config(plugin.config, root, true),
    output = autoTestOutput();
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(
    path.join(output, 'package.json'),
    JSON.stringify({ name: 'asterium-mail-smoke', version: '0.0.0', main: '.vite/build/main.js' }),
  );
  for (const config of await generator.getBuildConfigs())
    await build({
      ...config,
      logLevel: 'error',
      build: { ...config.build, outDir: path.join(output, '.vite/build'), emptyOutDir: false },
    });
  for (const config of await generator.getRendererConfig())
    await build({
      ...config,
      logLevel: 'error',
      build: { ...config.build, outDir: path.join(output, '.vite/renderer/main_window'), emptyOutDir: false },
    });
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'asterium-mail-desktop-'));
  const server = createTestNetServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  const child = spawnTestProcess(
    require('electron'),
    [output, '--asterium-profile=autotest', `--user-data-dir=${userData}`, `--remote-debugging-port=${port}`],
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
          throw new Error('Fresh desktop did not start: ' + diagnostic, { cause: error });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    const context = browser.contexts()[0];
    let page;
    for (let tries = 0; tries < 100; tries++) {
      page = context.pages().find((p) => !p.url().includes('startup.html') && p.url().includes('index.html'));
      if (page) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(page);
    await page.getByRole('button', { name: '伙伴能力中心', exact: true }).waitFor();
    const defaults = await page.evaluate(async () => ({
      mail: await window.asteriumMail.get(),
      environment: await window.asteriumEnvironment.get(),
    }));
    assert.equal(defaults.environment.profile, 'autotest');
    assert.equal(defaults.mail.backgroundEnabled, false);
    assert.deepEqual(defaults.mail.accounts, []);
    assert.deepEqual(defaults.mail.briefings, []);
    assert.deepEqual(defaults.mail.jobs, []);
    assert.deepEqual(defaults.mail.pendingCounts, {});
    const saveRejected = await page.evaluate(async () => {
      try {
        await window.asteriumMail.saveSetup({
          account: {
            provider: 'qq',
            email: 'synthetic@example.invalid',
            secret: 'synthetic-draft',
            enabled: true,
            partnerIds: [],
          },
        });
        return false;
      } catch (error) {
        return String(error).includes('邮箱操作未完成');
      }
    });
    assert.equal(saveRejected, true, 'The real setup IPC must validate before attempting a provider connection');
    assert.equal(defaults.environment.userDataDirectory.toLowerCase(), userData.toLowerCase());
    await page.getByRole('button', { name: '伙伴能力中心', exact: true }).click();
    await page.getByRole('button', { name: '邮箱', exact: true }).click();
    await page.getByLabel('邮箱地址').fill('synthetic@example.invalid');
    await page.getByLabel('客户端授权码').fill('synthetic-draft');
    await page.getByRole('button', { name: '检测连接', exact: true }).click();
    const validation = page.locator('.mail-account-editor [data-feedback="warning"]');
    await validation.waitFor();
    assert.equal(await validation.getAttribute('role'), 'status');
    assert.equal(await validation.textContent(), '邮箱地址与所选服务商不匹配');
    assert.equal(await page.getByLabel('客户端授权码').inputValue(), 'synthetic-draft');
    const next = await page.evaluate(() => window.asteriumMail.get());
    assert.equal(next.accounts.length, 0);
    await assert.rejects(fs.stat(path.join(userData, 'mail-jobs.v1.sqlite')), { code: 'ENOENT' });
    const evidence = autoTestEvidence('mail-desktop');
    await page.screenshot({ path: path.join(evidence, 'fresh-desktop.png') });
    await fs.writeFile(
      path.join(evidence, 'result.json'),
      JSON.stringify(
        {
          profile: 'autotest',
          mailApi: true,
          defaultOff: true,
          isolated: true,
          emptyMailboxHasNoSqliteWorker: true,
          invalidDraftPreserved: true,
          installerBuilt: false,
          nativeCliInvoked: false,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        evidence,
        mailApi: true,
        isolated: true,
        defaultOff: true,
        emptyMailboxHasNoSqliteWorker: true,
      }),
    );
  } finally {
    await browser?.close();
  }
  // A corrupt optional mailbox file must not prevent ordinary automation recovery.
  if (child.exitCode === null) {
    const closed = once(child, 'close');
    child.kill();
    await closed;
  }
  const at = new Date().toISOString();
  const definition = {
    id: 'synthetic-recovery-auto',
    revision: 1,
    scheduleRevision: 1,
    createdAt: at,
    updatedAt: at,
    effectiveFrom: at,
    requestId: 'synthetic-recovery',
    requestFingerprint: '',
    name: '合成恢复测试',
    instructions: '合成任务，不调用模型。',
    enabled: false,
    catchUp: 'skip',
    notifications: 'always',
    schedule: { type: 'daily', time: '09:00' },
    timezone: 'Asia/Shanghai',
    target: {
      partnerId: 'synthetic-absent-partner',
      conversationId: 'synthetic-chat',
      nativeThreadId: 'synthetic-thread',
      sourceMode: 'api_partner',
      bindingGeneration: 1,
    },
  };
  await fs.writeFile(path.join(userData, 'mail-accounts.v1.json'), '{synthetic-corruption');
  await fs.writeFile(
    path.join(userData, 'automations.v1.json'),
    JSON.stringify({
      version: 1,
      automations: [definition],
      runs: [
        {
          id: 'synthetic-recovery-run',
          automationId: definition.id,
          occurrenceId: 'synthetic-occurrence',
          attempt: 1,
          trigger: 'scheduled',
          scheduledAt: at,
          createdAt: at,
          updatedAt: at,
          state: 'starting',
          events: [],
          definition,
        },
      ],
    }),
  );
  const probe = createTestNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const recoveryPort = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const recoveryChild = spawnTestProcess(
    require('electron'),
    [
      output,
      '--asterium-profile=autotest',
      '--asterium-background-services',
      `--user-data-dir=${userData}`,
      `--remote-debugging-port=${recoveryPort}`,
    ],
    {
      cwd: output,
      windowsHide: true,
      env: { ...process.env, ASTERIUM_STARTUP_SMOKE: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let recoveryLog = '';
  recoveryChild.stderr.on('data', (bytes) => {
    recoveryLog = (recoveryLog + bytes).slice(-8000);
  });
  let recoveryBrowser;
  try {
    const deadline = Date.now() + 20000;
    for (;;) {
      try {
        recoveryBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${recoveryPort}`);
        break;
      } catch (error) {
        if (Date.now() >= deadline || recoveryChild.exitCode !== null)
          throw new Error('Recovery desktop did not start: ' + recoveryLog, { cause: error });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    let page;
    for (let count = 0; count < 100; count++) {
      page = recoveryBrowser
        .contexts()[0]
        .pages()
        .find((p) => p.url().includes('index.html'));
      if (page) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(page);
    await page.waitForFunction(async () => {
      const view = await window.asteriumAutomations?.get();
      return view?.runs.some((r) => r.id === 'synthetic-recovery-run' && r.state === 'uncertain');
    });
    assert.equal((await page.evaluate(() => window.asteriumEnvironment.get())).profile, 'autotest');
    const evidence = autoTestEvidence('mail-corruption-recovery');
    await fs.writeFile(
      path.join(evidence, 'result.json'),
      JSON.stringify({ optionalMailFailureIsolated: true, ordinaryAutomationRecovered: true, nativeCliInvoked: false }),
    );
    console.log(JSON.stringify({ evidence, optionalMailFailureIsolated: true, ordinaryAutomationRecovered: true }));
  } finally {
    await recoveryBrowser?.close();
  }
});
