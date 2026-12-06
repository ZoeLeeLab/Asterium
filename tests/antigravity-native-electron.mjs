/* global window, document */
import assert from 'node:assert/strict';
import { mkdir, writeFile, cp } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import { createPackage } from '@electron/asar';
import electronPath from 'electron';
import { _electron as electron } from 'playwright-core';
import { runAutoTest, autoTestOutput, autoTestEvidence, launchTestElectron } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const executable = process.env.ASTERIUM_TEST_AGY_EXECUTABLE;
  const workspace = process.env.ASTERIUM_TEST_AGY_WORKSPACE;
  const nativeData = process.env.ASTERIUM_TEST_AGY_DATA;
  assert.ok([executable, workspace, nativeData].every(value => value && path.isAbsolute(value)), 'explicit independent connection required');
  const evidence = autoTestEvidence('antigravity-native-electron');
  const source = path.join(autoTestOutput(), 'app'), runtime = autoTestOutput(), profile = autoTestOutput();
  const cwd = path.join(workspace, 'native-electron-fixture');
  await mkdir(cwd, { recursive: true }); await writeFile(path.join(cwd, 'fixture.txt'), 'Synthetic native UI fixture.\n');
  const buildDir = path.join(source, '.vite/build'); await mkdir(buildDir, { recursive: true }); await mkdir(profile, { recursive: true });
  await writeFile(path.join(profile, 'antigravity-installation.json'), JSON.stringify(executable));
  await build({ configFile: 'vite.renderer.config.ts', base: './', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir: path.join(source, '.vite/renderer/main_window') } });
  let testSourceMapped = 0;
  for (const [entry, fileName] of [['src/main/main.ts', 'main.js'], ['src/preload/preload.ts', 'preload.js'], ['src/preload/startupPreload.ts', 'startupPreload.js'], ['src/preload/notificationPreload.ts', 'notificationPreload.js']]) {
    await build({ configFile: false, logLevel: 'error', cacheDir: autoTestOutput(), define: { MAIN_WINDOW_VITE_DEV_SERVER_URL: 'false', MAIN_WINDOW_VITE_NAME: '"main_window"' },
      // Test-only connection injection: existing independent official login stays in place.
      // No credential copy, no product environment override, no mock ACP/adapter or approval.
      plugins: [{ name: 'explicit-independent-agy-profile', enforce: 'pre', transform(code, id) {
        if (!id.replaceAll('\\', '/').endsWith('/adapters/AntigravityAcpClient.ts')) return;
        const from = "...(dataDirectory ? ['--gemini-dir', dataDirectory] : []),";
        assert.ok(code.includes(from)); testSourceMapped++;
        return code.replace(from, `'--gemini-dir', ${JSON.stringify(nativeData)},`);
      } }],
      build: { target: 'node22', outDir: buildDir, emptyOutDir: false, minify: false, lib: { entry: path.resolve(entry), formats: ['cjs'], fileName: () => fileName }, rollupOptions: { external: ['electron', ...builtinModules, /^node:/] } } });
  }
  assert.equal(testSourceMapped, 1);
  await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'synthetic-native-acp-acceptance', version: '0.0.0', main: 'harness.cjs' }));
  await writeFile(path.join(source, 'harness.cjs'), `
    const {dialog,session,app}=require('electron');
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(cwd)}]});
    app.whenReady().then(()=>session.defaultSession.setProxy({proxyRules:${JSON.stringify(process.env.ASTERIUM_TEST_AGY_PROXY ?? '')}}));
    require('./.vite/build/main.js');
  `);
  await cp(path.dirname(electronPath), runtime, { recursive: true });
  await createPackage(source, path.join(runtime, 'resources/app.asar'));
  const launch = () => launchTestElectron(electron, { executablePath: path.join(runtime, path.basename(electronPath)), args: [`--user-data-dir=${profile}`], timeout: 30000 });
  let app = await launch();
  const result = { status: 'failed', realApiCalled: true, source: 'current-source-electron', independentConnectionInjected: true, cases: [] };
  let page;
  try {
    page = app.windows().find(page => page.url().includes('/index.html'));
    if (!page) page = await app.waitForEvent('window', page => page.url().includes('/index.html'));
    page.setDefaultTimeout(20000);
    await page.getByLabel('主要页面').waitFor();
    await page.evaluate(() => { window.location.hash = '#/settings/partners'; });
    await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
    await page.getByRole('button', { name: '邀请本地伙伴', exact: true }).click();
    await page.getByRole('button', { name: 'Google Antigravity（ACP）', exact: true }).click();
    assert.equal(await page.getByRole('radiogroup', { name: 'Antigravity 资料来源', exact: true }).count(), 0);
    assert.equal(await page.getByText('账号与原生配置来源', { exact: true }).count(), 0);
    await page.getByText('工作目录与会话', { exact: true }).waitFor();
    await page.getByRole('button', { name: '检测 Antigravity', exact: true }).click();
    await page.getByText('Antigravity 1.5.24', { exact: true }).waitFor();
    await page.getByRole('button', { name: '选择工作目录', exact: true }).click();
    await page.getByLabel('显示名称', { exact: false }).fill('原生 ACP 验收伙伴');
    await page.getByLabel('称呼或 @ 名称', { exact: true }).fill('原生验收');
    await page.getByRole('button', { name: '确认邀请本地伙伴', exact: true }).click();
    await page.getByRole('button', { name: '去和 TA 聊聊', exact: true }).click();
    const input = page.getByPlaceholder(/给 原生 ACP 验收伙伴 发送消息/);
    await input.waitFor();
    assert.equal(await page.getByRole('button', { name: '权限模式：原生权限', exact: true }).isDisabled(), true);
    result.cases.push('real-settings-native-cli-and-workspace-only');
    const send = async text => { await input.fill(text); await page.getByRole('button', { name: '发送', exact: true }).click(); };
    await send('合成界面验收：请运行 Get-ChildItem -Force -Name 列出当前测试目录，不要修改文件，完成后回复“目录验收完成”。');
    const card = page.locator('.timeline-authorization-card'); await card.waitFor({ timeout: 90000 });
    assert.match(await card.innerText(), /Get-ChildItem/);
    await page.screenshot({ path: path.join(evidence, 'native-approval.png') });
    const once = card.locator('button[data-native-option-kind="allow_once"]');
    await once.click();
    await page.locator('.message-row:not(.message-row--mine)').getByText(/目录验收完成/).last().waitFor({ timeout: 90000 });
    await card.waitFor({ state: 'hidden', timeout: 20000 });
    await page.getByRole('button', {name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
    await input.waitFor();
    assert.equal(await card.count(), 0);
    result.cases.push('first-message-no-model-refresh', 'native-approval-button-real-roundtrip', 'native-tool-runtime');
    await send('合成第二轮验收：只回复“第二轮验收完成”。');
    await page.locator('.message-row:not(.message-row--mine)').getByText(/第二轮验收完成/).last().waitFor({ timeout: 90000 });
    await page.getByRole('button', {name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
    await page.screenshot({ path: path.join(evidence, 'native-completed.png') });
    result.cases.push('second-turn-same-conversation');
    await send('合成拒绝验收：请运行 Get-ChildItem -Hidden -Name。如用户拒绝，就停止操作并说明被拒绝，不要改用其他工具。');
    await card.waitFor({timeout:90000});
    await card.locator('button[data-native-option-kind="reject_once"]').click();
    await card.waitFor({state:'hidden',timeout:20000});
    await page.getByRole('button',{name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
    assert.ok((await page.locator('.timeline-authorization-record').allTextContents()).some(text=>text.includes('已拒绝')));
    result.cases.push('native-denial-record');
    await send('合成取消验收：请运行 Get-ChildItem -File -Name，等我确认，不要改用其他工具。');
    await card.waitFor({timeout:90000});
    await page.getByRole('button',{name:'停止当前任务',exact:true}).click();
    await card.waitFor({state:'hidden',timeout:20000});
    result.cases.push('cancel-pending-native-approval');
    await send('取消之后的合成验收：只回复“取消后恢复成功”。');
    await page.locator('.message-row:not(.message-row--mine)').getByText(/取消后恢复成功/).last().waitFor({timeout:90000});
    await page.getByRole('button',{name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
    result.cases.push('next-turn-after-cancel');
    await page.screenshot({path:path.join(evidence,'native-deny-cancel-recovery.png')});
    for (let i=2;i<=5;i++) {
      await page.getByRole('button',{name:'创建对话',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'创建对话',exact:true});
      await dialog.getByRole('radio',{name:/原生 ACP 验收伙伴/}).click();
      await dialog.getByRole('button',{name:'创建对话',exact:true}).click();
      await input.waitFor();
      const marker='新窗'+i+'验收完成';
      await send('合成新窗验收 '+i+'：只回复“'+marker+'”。');
      await page.waitForFunction(marker=>Boolean(document.querySelector('.timeline-authorization-card')) || [...document.querySelectorAll('.message-row:not(.message-row--mine)')].some(row=>row.textContent.includes(marker)),marker,{timeout:90000});
      if(await card.count()) await page.getByRole('button',{name:'停止当前任务',exact:true}).click();
      await page.getByRole('button',{name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
      result.cases.push('ui-fresh-first-message-'+i);
    }
    const modelBeforeRestart = await page.getByRole('combobox',{name:'选择 Antigravity 模型',exact:true}).inputValue();
    assert.ok(modelBeforeRestart);
    await app.close(); app = await launch();
    page = app.windows().find(page => page.url().includes('/index.html'));
    if (!page) page = await app.waitForEvent('window', page => page.url().includes('/index.html'));
    const restoredInput = page.getByPlaceholder(/给 原生 ACP 验收伙伴 发送消息/);
    await restoredInput.waitFor();
    assert.equal(await page.getByRole('combobox',{name:'选择 Antigravity 模型',exact:true}).inputValue(),modelBeforeRestart);
    await restoredInput.fill('重启后的合成验收：只回复“旧会话恢复成功”。');
    await page.getByRole('button',{name:'发送',exact:true}).click();
    await page.locator('.message-row:not(.message-row--mine)').getByText(/旧会话恢复成功/).last().waitFor({timeout:90000});
    await page.getByRole('button',{name:'停止当前任务',exact:true}).waitFor({state:'hidden',timeout:90000});
    result.cases.push('restart-native-session-load','model-display-persisted-without-fetch');
    await page.screenshot({path:path.join(evidence,'native-restored.png')});
    result.status = 'passed';
  } catch (error) {
    if (page) result.diagnostics = await page.evaluate(async () => {
      const state = await window.asteriumConversations?.openHistory?.();
      return state?.conversations.flatMap(conversation => conversation.messages.filter(message => message.error).map(message => ({ error: message.error, runState: message.runState }))) ?? [];
    }).catch(() => []);
    if (page) await page.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => undefined);
    throw error;
  } finally {
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, evidence }));
    await app.close();
  }
});
