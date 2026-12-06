/* global window, document, requestAnimationFrame, cancelAnimationFrame */
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { build, preview } from 'vite';
import { chromium } from 'playwright-core';
import { autoTestEvidence, autoTestOutput, createTestViteServer, launchTestBrowser, runAutoTest } from './helpers/autoTest.mjs';

// Production renderer with synthetic ACP-shaped events. No CLI, account, network service or daily history.
await runAutoTest(async () => {
  const evidence = autoTestEvidence('antigravity-renderer-load');
  const outDir = autoTestOutput();
  const config = { configFile: 'vite.renderer.config.ts', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir, emptyOutDir: false } };
  await build(config);
  const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  const browser = await launchTestBrowser(chromium, { headless: true, executablePath: process.env.ASTERIUM_BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, reducedMotion: 'reduce' });
  const loader = await createTestViteServer({ configFile: 'vite.renderer.config.ts', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
  const { SingleChatHistoryStore } = await loader.ssrLoadModule(path.resolve('src/main/conversation/SingleChatHistoryStore.ts'));
  const history = new SingleChatHistoryStore(autoTestOutput());
  await page.exposeBinding('fixtureAgyHistory', async (_, operation, value) => {
    if (operation === 'open') return history.openRecent();
    if (operation === 'write') return history.write(value);
    if (operation === 'page') return history.readPage(value);
    assert.equal(operation, 'migrate');
    await history.initialize(async () => ({ ...value, deletedConversationIds: [] }));
    return history.openRecent();
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const createdAt = '2026-01-01T00:00:00Z', partnerId = 'synthetic-agy', conversationId = 'synthetic-load-chat';
      localStorage.setItem('asterium.prototype.v7', JSON.stringify({ version: 7,
        userProfile: { id: 'asterium:user:local', displayName: '合成用户', introduction: '', audience: 'all', updatedAt: createdAt },
        partners: [{ id: partnerId, publicIdentity: { displayName: '合成原生伙伴', introduction: '', expertise: '', mentionName: '合成伙伴' },
          createdAt, accent: '#5588aa', status: 'online', sourceMode: 'local_cli', adapterType: 'antigravity_acp', connectionKind: 'local_antigravity',
          isPrototype: false, location: 'local', sessionMode: 'resume', partnerRootGrantId: 'synthetic-root', defaultPermissionMode: 'manual' }],
        activePartnerId: partnerId, activeConversationId: conversationId, projects: [], groupChats: [],
        conversations: [{ id: conversationId, partnerId, title: '合成长对话', sessionId: 'synthetic-session', partnerRootGrantId: 'synthetic-root', updatedAt: createdAt,
          messages: Array.from({ length: 600 }, (_, index) => ({ id: `synthetic-message-${index}`, authorId: index % 2 ? partnerId : 'asterium:user:local',
            content: index % 2 ? ('合成长对话正文。\n\n- 第一项\n- 第二项\n\n```text\nsynthetic\n```\n').repeat(8) : `合成问题 ${index}`,
            createdAt: '00:00', status: 'delivered', ...(index === 598 ? { clientMessageId: 'synthetic-client' } : {}),
            ...(index % 2 ? { runId: `synthetic-old-${index}`, runState: 'completed' } : {}) })) }],
      }));
      let listener, sequence = 0, timer;
      window.asteriumConversations = { listDeleted: async () => [], openHistory: () => window.fixtureAgyHistory('open'),
        migrateHistory: value => window.fixtureAgyHistory('migrate', value), writeHistory: value => window.fixtureAgyHistory('write', value),
        readHistoryPage: value => window.fixtureAgyHistory('page', value) };
      const fixture = window.__agyLoad = { events: 0, updates: 0, approval: undefined };
      const emit = (type, fields = {}) => { fixture.events++; listener({ protocolVersion: 2, type, eventId: `synthetic-event-${++sequence}`, sequence,
        partnerId, conversationId, connectionSource: 'local_cli', runId: 'synthetic-active-run', sessionId: 'synthetic-session', clientMessageId: 'synthetic-client', occurredAt: createdAt, ...fields }); };
      window.asteriumAgents = { onEvent: next => { listener = next; return () => { listener = undefined; }; },
        listAntigravityModels: async () => ({ models: [{ model: 'synthetic-model', displayName: 'Synthetic model' }], currentModel: 'synthetic-model' }),
        resolveAuthorization: async command => { fixture.approval = command; emit('authorization.resolved', { authorizationId: 'synthetic-approval', decision: 'deny' });
          emit('reasoning.completed', { reasoningId: 'synthetic-thought', outcome: 'completed', truncated: false }); emit('run.completed', { finishReason: 'end_turn' }); },
      };
      fixture.start = () => {
        emit('session.bound', { isNew: false }); emit('message.accepted');
        emit('reasoning.started', { reasoningId: 'synthetic-thought', summary: '伙伴正在思考…' });
        emit('reasoning.delta', { reasoningId: 'synthetic-thought', text: '**合成思考详情**。'.repeat(12000) });
        emit('tool.started', { toolCallId: 'synthetic-tool', toolName: 'native_command', summary: '合成工具', detail: 'Synthetic output. '.repeat(8000), mutatesExternalState: false });
        emit('text.delta', { text: '合成长输出。'.repeat(3000) });
        timer = window.setInterval(() => { fixture.updates++; emit('text.delta', { text: `片段${fixture.updates}。` });
          emit('tool.progress', { toolCallId: 'synthetic-tool', summary: `正在处理 ${fixture.updates}` });
          emit('plan.updated', { status: 'executing', steps: [{ id: 'synthetic-step', text: `步骤 ${fixture.updates}`, status: 'in_progress' }] }); }, 75);
      };
      fixture.pause = () => { window.clearInterval(timer); emit('tool.completed', { toolCallId: 'synthetic-tool', outcome: 'success', summary: '合成工具结束' });
        emit('authorization.requested', { authorizationId: 'synthetic-approval', toolCallId: 'synthetic-write', action: 'write_file', risk: 'high', summary: '合成审批', targets: [],
          nativeOptions: [{ optionId: 'synthetic-deny', name: '拒绝本次', kind: 'reject_once' }, { optionId: 'synthetic-allow', name: '允许本次', kind: 'allow_once' }] }); };
    });
    const address = server.httpServer.address();
    await page.goto(`http://127.0.0.1:${address.port}/#/chat`);
    const editor = page.locator('form.composer textarea').first(), list = page.locator('.message-list');
    await editor.waitFor(); await list.locator('.message-row').last().waitFor();
    assert.ok(await list.locator('.message-row').count() <= 100, 'long history must stay windowed');
    await page.evaluate(() => {
      const metrics = window.__agyLoadMetrics = { longTasks: [], frameGaps: [] };
      const observer = new PerformanceObserver(entries => metrics.longTasks.push(...entries.getEntries().map(entry => entry.duration)));
      observer.observe({ type: 'longtask', buffered: false });
      let last = performance.now(), frame;
      const tick = now => { metrics.frameGaps.push(now - last); last = now; frame = requestAnimationFrame(tick); };
      frame = requestAnimationFrame(tick); metrics.stop = () => { observer.disconnect(); cancelAnimationFrame(frame); };
      window.__agyLoad.start();
    });
    await list.locator('.message-row').last().getByText(/合成长输出/).waitFor();
    const draft = 'synthetic draft stays intact while native progress keeps arriving';
    await editor.pressSequentially(draft, { delay: 18 });
    await list.hover(); await page.mouse.wheel(0, -1200);
    await page.waitForFunction(() => window.__agyLoad.updates >= 48);
    assert.equal(await editor.inputValue(), draft);
    assert.ok(await list.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight) > 100, 'updates must not pull an older reader to the bottom');
    assert.equal(await page.locator('.timeline-reasoning__body').count(), 0, 'large closed reasoning stays unmounted');
    await page.evaluate(() => window.__agyLoad.pause());
    const approval = page.locator('.timeline-authorization-card'); await approval.waitFor();
    await editor.pressSequentially(' plus approval', { delay: 18 });
    assert.equal(await editor.inputValue(), draft + ' plus approval');
    await approval.locator('button[data-native-option-kind="reject_once"]').click();
    await page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ state: 'hidden' });
    const result = await page.evaluate(() => { const metrics = window.__agyLoadMetrics; metrics.stop(); return { synthetic: true, viewport: '2560x1440', historyMessages: 600,
      events: window.__agyLoad.events, updates: window.__agyLoad.updates, maxLongTaskMs: Math.max(0, ...metrics.longTasks), maxFrameGapMs: Math.max(0, ...metrics.frameGaps),
      approvalOption: window.__agyLoad.approval?.nativeOptionId, rows: document.querySelectorAll('.message-list .message-row').length }; });
    await writeFile(path.join(evidence, 'metrics.json'), JSON.stringify({ ...result, errors }, null, 2));
    assert.equal(result.approvalOption, 'synthetic-deny'); assert.deepEqual(errors, []);
    assert.ok(result.maxFrameGapMs < 1000, 'renderer must not stall a full second during this synthetic workload');
    await page.screenshot({ path: path.join(evidence, 'load-completed.png') });
    console.log(JSON.stringify({ status: 'passed', ...result, evidence }));
  } finally { await browser.close(); await loader.close(); await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve())); }
});
