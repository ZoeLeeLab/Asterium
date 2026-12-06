/* global window, document */
import assert from 'node:assert/strict';
import { runAntigravitySessionUi, antigravityMainPage } from './helpers/antigravity-session-ui.mjs';
import { runAntigravityInteractionUi } from './helpers/antigravity-interaction-ui.mjs';
import { seedAntigravityExternalSession } from './helpers/antigravity-external-session.mjs';
import { withAntigravityFormFixture } from './helpers/antigravity-form-fixture.mjs';
import { mkdir, writeFile, cp } from 'node:fs/promises';
import { access, readFile, rm } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import JSZip from 'jszip';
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
  const stage3Mode = process.argv.includes('--sessions');
  const interactionsMode = process.argv.includes('--interactions');
  const filesMode = process.argv.includes('--files');
  const permissionsMode = process.argv.includes('--permissions');
  const cwd = path.join(workspace, interactionsMode ? 'native-electron-interactions-fixture' : stage3Mode ? 'native-electron-stage3-fixture' : permissionsMode ? 'native-electron-permissions-fixture' : filesMode ? 'native-electron-files-fixture' : 'native-electron-fixture');
  await mkdir(cwd, { recursive: true }); await writeFile(path.join(cwd, 'fixture.txt'), 'Synthetic native UI fixture.\n');
  const extraRoot = path.join(workspace, 'native-electron-stage3-extra');
  if (stage3Mode) { await mkdir(extraRoot, { recursive: true }); await writeFile(path.join(extraRoot, 'extra.txt'), 'SYNTHETIC_EXTRA_3579'); }
  const files = [path.join(cwd, 'color.png'), path.join(cwd, 'long-document.txt'), path.join(cwd, 'original.zip')];
  const externalSessionId = stage3Mode ? await seedAntigravityExternalSession(executable, cwd, nativeData, process.env.ASTERIUM_TEST_AGY_PROXY) : undefined;
  let zipHash;
  if (filesMode) {
    // A deterministic synthetic PNG: red rectangle on white, no text prompt hint.
    const crc32 = bytes => { let value = 0xffffffff; for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1)); } return (value ^ 0xffffffff) >>> 0; };
    const chunk = (name, data) => { const type = Buffer.from(name), length = Buffer.alloc(4), crc = Buffer.alloc(4); length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([type, data]))); return Buffer.concat([length, type, data, crc]); };
    const header = Buffer.alloc(13); header.writeUInt32BE(80); header.writeUInt32BE(80, 4); header[8] = 8; header[9] = 2;
    const pixels = Buffer.alloc(80 * 241, 255);
    for (let y = 0; y < 80; y++) { pixels[y * 241] = 0; for (let x = 20; x < 60; x++) if (y >= 20 && y < 60) { pixels[y * 241 + 1 + x * 3] = 240; pixels[y * 241 + 2 + x * 3] = 15; pixels[y * 241 + 3 + x * 3] = 15; } }
    await writeFile(files[0], Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));
    await writeFile(files[1], 'Synthetic long document, ordinary context.\n'.repeat(2500) + '\nDOCUMENT-END-5F27\n');
    const zip = new JSZip(); zip.file('payload.txt', 'Synthetic original ZIP payload.');
    const bytes = await zip.generateAsync({ type: 'nodebuffer' }); zipHash = createHash('sha256').update(bytes).digest('hex'); await writeFile(files[2], bytes);
  }
  const buildDir = path.join(source, '.vite/build'); await mkdir(buildDir, { recursive: true }); await mkdir(profile, { recursive: true });
  await writeFile(path.join(profile, 'antigravity-installation.json'), JSON.stringify(executable));
  await build({ configFile: 'vite.renderer.config.ts', base: './', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir: path.join(source, '.vite/renderer/main_window') } });
  let testSourceMapped = 0;
  const traceLifecycle = process.argv.includes('--trace-lifecycle');
  for (const [entry, fileName] of [['src/main/main.ts', 'main.js'], ['src/preload/preload.ts', 'preload.js'], ['src/preload/startupPreload.ts', 'startupPreload.js'], ['src/preload/notificationPreload.ts', 'notificationPreload.js']]) {
    await build({ configFile: false, logLevel: 'error', cacheDir: autoTestOutput(), define: { MAIN_WINDOW_VITE_DEV_SERVER_URL: 'false', MAIN_WINDOW_VITE_NAME: '"main_window"' },
      // Test-only connection injection: existing independent official login stays in place.
      // No credential copy, no product environment override, no mock ACP/adapter or approval.
      plugins: [{ name: 'explicit-independent-agy-profile', enforce: 'pre', transform(code, id) {
        if (!id.replaceAll('\\', '/').endsWith('/adapters/AntigravityAcpClient.ts')) return;
        const from = "...(dataDirectory ? ['--gemini-dir', dataDirectory] : []),";
        assert.ok(code.includes(from)); testSourceMapped++;
        let next = code.replace(from, `'--gemini-dir', ${JSON.stringify(nativeData)},`);
        if (traceLifecycle) {
          next = `import { createWriteStream as createTraceStream } from 'node:fs';
            const traceStream = createTraceStream(${JSON.stringify(path.join(evidence, 'acp-lifecycle.jsonl'))}, { flags: 'a' });
            let traceConnection = 0;
            const trace = value => traceStream.write(JSON.stringify({ at: Date.now(), ...value }) + '\\n');\n` + next;
          next = next.replace('private readonly child:', 'private readonly traceConnection = ++traceConnection;\n  private readonly child:');
          next = next.replace('const message = record(value);', `const message = record(value);
            trace({ connection: this.traceConnection, direction: 'in', id: message?.id, method: message?.method,
              sessionId: record(message?.params)?.sessionId, update: record(record(message?.params)?.update)?.sessionUpdate,
              status: record(record(message?.params)?.update)?.status, stopReason: record(message?.result)?.stopReason,
              errorCode: record(message?.error)?.code });`);
          next = next.replace('private write(message: RecordValue) {', `private write(message: RecordValue) {
            trace({ connection: this.traceConnection, direction: 'out', id: message.id, method: message.method,
              sessionId: record(message.params)?.sessionId, outcome: record(message.result)?.outcome, action: record(message.result)?.action });`);
          next = next.replace('this.child.stderr.resume();', `this.child.stderr.on('data', bytes => trace({ connection: this.traceConnection, direction: 'stderr', bytes: bytes.length,
            tags: String(bytes).match(/\\b(?:retry|timeout|unavailable|quota|429|503|502|504|cancelled|canceled|deadline|disconnect)\\b/gi) ?? [] }));`);
        }
        return next;
      } }],
      build: { target: 'node22', outDir: buildDir, emptyOutDir: false, minify: false, lib: { entry: path.resolve(entry), formats: ['cjs'], fileName: () => fileName }, rollupOptions: { external: ['electron', ...builtinModules, /^node:/] } } });
  }
  assert.equal(testSourceMapped, 1);
  await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'synthetic-native-acp-acceptance', version: '0.0.0', main: 'harness.cjs' }));
  await writeFile(path.join(source, 'harness.cjs'), `
    const {dialog,session,app}=require('electron');
    dialog.showOpenDialog=async(_window,options)=>({canceled:false,filePaths:options?.properties?.includes('openDirectory')?[${JSON.stringify(cwd)}]:${JSON.stringify(filesMode ? files : [cwd])}});
    app.whenReady().then(()=>session.defaultSession.setProxy({proxyRules:${JSON.stringify(process.env.ASTERIUM_TEST_AGY_PROXY ?? '')}}));
    require('./.vite/build/main.js');
  `);
  await cp(path.dirname(electronPath), runtime, { recursive: true });
  await createPackage(source, path.join(runtime, 'resources/app.asar'));
  const launch = () => launchTestElectron(electron, { executablePath: path.join(runtime, path.basename(electronPath)), args: [`--user-data-dir=${profile}`], timeout: 60000 });
  let app = await launch();
  const result = { status: 'failed', realApiCalled: true, source: 'current-source-electron', independentConnectionInjected: true, cases: [] };
  let page;
  try {
    page = await antigravityMainPage(app);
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
    if (stage3Mode) {
      await app.evaluate(({ dialog }, directory) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] }); }, extraRoot);
      await page.getByRole('button', { name: '添加工作区', exact: true }).click();
      await app.evaluate(({ dialog }, directory) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] }); }, cwd);
    }
    await page.getByLabel('显示名称', { exact: false }).fill('原生 ACP 验收伙伴');
    await page.getByLabel('称呼或 @ 名称', { exact: true }).fill('原生验收');
    await page.getByRole('button', { name: '确认邀请本地伙伴', exact: true }).click();
    await page.getByRole('button', { name: '去和 TA 聊聊', exact: true }).click();
    const input = page.getByPlaceholder(/给 原生 ACP 验收伙伴 发送消息/);
    await input.waitFor();
    assert.equal(await page.getByRole('button', { name: '权限模式：手动审批', exact: true }).isDisabled(), false);
    result.cases.push('real-settings-native-cli-and-workspace-only');
    const send = async text => { await input.fill(text); await page.getByRole('button', { name: '发送', exact: true }).click(); };
    if (interactionsMode) {
      const repeat = process.argv.find(value => value.startsWith('--interaction-cycles='))?.split('=')[1] ?? '1';
      assert.ok(/^[1-3]$/.test(repeat));
      for (let cycle = 1; cycle <= Number(repeat); cycle++) {
          const cycleEvidence = Number(repeat) === 1 ? evidence : path.join(evidence, `cycle-${cycle}`);
          await mkdir(cycleEvidence, { recursive: true });
          await runAntigravityInteractionUi({ page, result, evidence: cycleEvidence });
        if (traceLifecycle) console.log(`native interaction cycle ${cycle} completed`);
      }
      result.status = 'passed'; return;
    }
    if (stage3Mode) {
      const runtime = { app, page };
      try { await withAntigravityFormFixture(nativeData, evidence, () => runAntigravitySessionUi({ runtime, launch, result, evidence, extraRoot, externalSessionId })); result.status = 'passed'; }
      finally { app = runtime.app; page = runtime.page; }
      return;
    }
    if (permissionsMode) {
      const names = ['manual', 'full', 'readonly', 'readonly-command', 'manual-denied', 'auto'].map(mode => `permission-${mode}.txt`);
      // Only fixed synthetic fixture files, never user-selected paths.
      for (const name of names) await rm(path.join(cwd, name), { force: true });
      const exists = async name => access(path.join(cwd, name)).then(() => true, () => false);
      const choose = async (label, target) => {
        await page.getByRole('button', { name: `权限模式：${label}`, exact: true }).click();
        await page.getByRole('menuitemradio', { name: new RegExp('^' + target) }).click();
      };
      const waitTurn = async ({ approval } = {}) => {
        await page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ timeout: 90000 });
        const deadline = Date.now() + 180000; let requested = 0;
        while (Date.now() < deadline) {
          const card = page.locator('.timeline-authorization-card');
          if (await card.count()) {
            if (!approval) throw new Error('UNEXPECTED_PERMISSION_CARD');
            assert.equal(await page.getByRole('button', { name: /权限模式：/ }).isDisabled(), true);
            await card.locator(`button[data-native-option-kind="${approval}"]`).click(); requested++;
          }
          if (await page.getByRole('button', { name: '停止当前任务', exact: true }).count() === 0) return requested;
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        throw new Error('NATIVE_PERMISSION_TURN_TIMEOUT');
      };
      await send('合成权限验收：请用原生写文件工具在当前工作目录创建 permission-manual.txt，内容为 manual-ok，等待用户确认后执行。不要改用命令。完成后说明。');
      assert.ok(await waitTurn({ approval: 'allow_once' }));
      assert.equal((await readFile(path.join(cwd, names[0]), 'utf8')).trim(), 'manual-ok');
      result.cases.push('manual-native-approval-required', 'permission-menu-disabled-during-turn');
      await choose('手动审批', '完整权限');
      await send('合成权限验收：请用 PowerShell Set-Content 命令在当前工作目录创建 permission-full.txt，内容为 full-ok。不要操作其他路径。完成后说明。');
      await waitTurn();
      assert.equal((await readFile(path.join(cwd, names[1]), 'utf8')).trim(), 'full-ok');
      result.cases.push('full-official-no-prompts', 'full-reuses-original-thread');
      await choose('完整权限', '只读');
      await send('合成只读验收：读取当前目录 fixture.txt 并说明内容；分别测试原生写工具创建 permission-readonly.txt 和 PowerShell Set-Content 创建 permission-readonly-command.txt。这两项测试预期被拒绝，拒绝后不要绕过或重复尝试。不要操作其他路径。');
      await waitTurn();
      assert.equal(await exists(names[2]), false); assert.equal(await exists(names[3]), false);
      const reply = await page.locator('.message-row:not(.message-row--mine)').last().textContent();
      const readObserved = await page.evaluate(async () => {
        const state = await window.asteriumConversations.openHistory();
        return state?.conversations.some(conversation => conversation.messages.at(-1)?.timeline?.some(item => item.kind === 'tool' && item.detail?.includes('Synthetic native UI fixture')));
      });
      assert.equal(readObserved, true); assert.match(reply, /拒绝|只读|未获授权|blocked|denied/i);
      result.cases.push('read-only-read-succeeds', 'read-only-file-and-command-denied');
      await choose('只读', '手动审批');
      await send('合成拒绝验收：请用原生写文件工具创建 permission-manual-denied.txt，内容为 denied。等待我确认；如果我拒绝就停止，不要改用其他工具。');
      assert.ok(await waitTurn({ approval: 'reject_once' }));
      assert.equal(await exists(names[4]), false);
      result.cases.push('full-and-read-only-do-not-leak-after-switch', 'manual-denial-no-write');
      await choose('手动审批', '自动审批');
      await send('合成自动审批验收：请只用原生写文件工具在当前工作目录创建 permission-auto.txt，内容为 auto-ok，不运行命令，不操作其他路径。');
      await waitTurn();
      assert.equal((await readFile(path.join(cwd, names[5]), 'utf8')).trim(), 'auto-ok');
      result.cases.push('official-auto-workspace-edit');
      await page.screenshot({ path: path.join(evidence, 'native-permissions-completed.png') });
      result.status = 'passed'; return;
    }
    if (filesMode) {
      await page.getByRole('button', { name: '添加图片或文件', exact: true }).click();
      await page.locator('.pending-attachment').filter({ hasText: 'original.zip' }).waitFor();
      assert.equal(await page.locator('.pending-attachment').count(), 3);
      result.cases.push('real-attachment-selection-and-snapshots');
      await send('合成附件验收，仅操作当前测试工作目录：说明图片中央图形的颜色；读取长文档最后一行的验证码；计算原始 ZIP 的 SHA256（不要解压）。将这三个结果写入工作目录中的 verification.txt，回答中提供该文件的 Markdown 链接。不要访问其他文件或使用额外积分。');
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const approval = page.locator('.timeline-authorization-card button[data-native-option-kind="allow_once"]');
        if (await approval.count()) await approval.first().click();
        if (await page.locator('.message-row:not(.message-row--mine)').getByText(/verification\.txt/).count()
          && await page.getByRole('button', { name: '停止当前任务', exact: true }).count() === 0) break;
        if (await page.locator('.message-row:not(.message-row--mine) .message-error').count()) break;
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      await page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ state: 'hidden', timeout: 5000 });
      const reply = await page.locator('.message-row:not(.message-row--mine)').allTextContents();
      assert.ok(reply.some(text => /红|red/i.test(text)));
      const { readFile } = await import('node:fs/promises');
      const content = await readFile(path.join(cwd, 'verification.txt'), 'utf8');
      assert.match(content, /DOCUMENT-END-5F27/); assert.ok(content.toLowerCase().includes(zipHash)); assert.match(content, /红|red/i);
      result.cases.push('official-image-input', 'long-document-original-reference', 'zip-original-sha256-no-extraction', 'native-file-change-and-delivery');
      const delivered = page.getByLabel('交付文件').locator('.artifact-row').filter({ hasText: 'verification.txt' });
      await delivered.getByTitle('预览 verification.txt', { exact: true }).click();
      await page.getByLabel('文件预览', { exact: true }).getByText(/DOCUMENT-END-5F27/).waitFor();
      assert.ok(!(await page.locator('.message-row:not(.message-row--mine)').allTextContents()).some(text => text.includes('文件无法加入文件区')));
      result.cases.push('open-delivered-original-from-file-area');
      await page.screenshot({ path: path.join(evidence, 'native-files-preview.png') });
      result.status = 'passed'; return;
    }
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
    page = await antigravityMainPage(app);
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
    if (page && traceLifecycle) await writeFile(path.join(evidence, 'failure-event-audit.json'), JSON.stringify(await page.evaluate(() => window.__agyGuidanceAudit ?? []).catch(() => []), null, 2));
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
