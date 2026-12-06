/* global window */
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { runAntigravitySteeringUi } from './antigravity-interaction-ui.mjs';

export async function antigravityMainPage(app) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const page = app.windows().find(window => window.url().includes('/index.html'));
    if (page) return page;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('ANTIGRAVITY_MAIN_PAGE_NOT_READY');
}

export async function runAntigravitySessionUi({ runtime, launch, result, evidence, extraRoot, externalSessionId }) {
  let page = runtime.page;
  page.setDefaultTimeout(30000);
  const input = () => page.locator('form.composer textarea').first();
  const send = async text => { await input().fill(text); await page.getByRole('button', { name: '发送', exact: true }).click(); };
  const settle = async () => {
    await page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ timeout: 90000 });
    const deadline = Date.now() + 180000; let forms = 0;
    while (Date.now() < deadline) {
      const approval = page.locator('.timeline-authorization-card');
      if (await approval.count()) await approval.locator('button[data-native-option-kind="allow_once"]').click();
      const card = page.locator('.timeline-user-input-card');
      if (await card.count()) {
        for (const field of await card.locator('fieldset').all()) {
          if (await field.locator('input[type=radio]').count()) await field.locator('input[type=radio]').first().check();
          else await field.locator('textarea').fill('synthetic-answer');
        }
        await card.getByRole('button', { name: '提交回答', exact: true }).click(); forms++;
      }
      if (!await page.getByRole('button', { name: '停止当前任务', exact: true }).count()) return forms;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw Error('STAGE3_TURN_TIMEOUT');
  };
  await page.getByRole('combobox', { name: '选择 Antigravity 模型', exact: true }).focus();
  await page.getByRole('combobox', { name: '选择 Antigravity 思考强度', exact: true }).selectOption('low');
  await send('这是原生会话合成验收。请记住口令“蓝桥2468”，只回复“口令已记住”，不要调用工具。');
  await settle(); console.log('stage3: first reply completed');
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/口令已记住/).waitFor();
  const nativeSession = await page.evaluate(async () => {
    const state = await window.asteriumConversations.openHistory();
    return state.conversations.find(conversation => conversation.sessionId)?.sessionId;
  });
  assert.ok(nativeSession);
  const thinking = page.getByRole('combobox', { name: '选择 Antigravity 思考强度', exact: true });
  await thinking.selectOption('low');
  await page.getByRole('button', { name: '指令', exact: true }).click();
  await page.getByRole('menuitem', { name: /^\/compact/ }).click();
  assert.equal(await input().inputValue(), '/compact ');
  await input().fill('');
  result.cases.push('live-model-thinking-pickers', 'native-command-menu-preserves-draft-entry');
  await send(`合成额外工作区验收：读取已授权文件 ${path.join(extraRoot, 'extra.txt')}，只回复里面的验证码，不改动文件。`);
  await settle();
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/SYNTHETIC_EXTRA_3579/).waitFor();
  result.cases.push('authorized-extra-root-native-read');

  await page.getByRole('button', { name: '指令', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: /^计划模式/ }).click();
  await send('合成计划验收：请为“读取合成文本、概括内容”列两步短计划，只说明计划，不读取或写入文件。');
  await settle();
  assert.equal(await thinking.inputValue(), 'low');
  const planSaved = await page.evaluate(async () => {
    const state = await window.asteriumConversations.openHistory();
    return state.conversations.some(conversation => conversation.planMode === 'plan' && conversation.antigravityModel?.thinkingLevel === 'low' && conversation.messages.at(-1)?.runState === 'completed');
  });
  assert.equal(planSaved, true);
  result.cases.push('official-plan-and-thinking-roundtrip'); console.log('stage3: plan and thinking confirmed');
  await page.getByRole('button', { name: '指令', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: /^计划模式/ }).click();
  await send('合成提问验收：请调用 MCP 工具 synthetic_choose_strategy，让我在 small 和 large 之间选择一个合成策略。等待工具返回后，简短复述其结果。不要把问句只写成普通聊天文字，也不要自行替用户选择。');
  const forms = await settle(); console.log('stage3: official forms observed '+forms);
  if (forms) result.cases.push('native-form-answer-roundtrip');
  else {
    const trace = await readFile(path.join(evidence, 'native-mcp-form.jsonl'), 'utf8').catch(() => '');
    result.nativeForm = trace.includes('"supportsForm":false') ? 'not-supported-by-cli-mcp-client'
      : trace.includes('"type":"form-response","action":"cancel"') ? 'not-forwarded-by-official-acp' : 'not-emitted-by-official-agent';
    assert.notEqual(result.nativeForm, 'not-emitted-by-official-agent', 'a real native MCP attempt must be recorded');
  }

  await send('/compact 保留合成验收口令与已授权工作目录的上下文。'); await settle();
  const compactEnded = await page.evaluate(async () => { const state = await window.asteriumConversations.openHistory(); return state.conversations.some(conversation => conversation.messages.at(-1)?.runState === 'completed'); });
  assert.equal(compactEnded, true); result.cases.push('native-compact-command-completed');

  await runtime.app.close(); runtime.app = await launch();
  page = await antigravityMainPage(runtime.app);
  runtime.page = page;
  await page.locator('form.composer textarea').first().waitFor();
  assert.equal(await page.getByRole('combobox', { name: '选择 Antigravity 思考强度', exact: true }).inputValue(), 'low');
  await send('合成恢复验收：回复之前让你记住的口令，不调用工具。');
  await settle();
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/蓝桥2468/).waitFor();
  const restored = await page.evaluate(async () => {
    const state = await window.asteriumConversations.openHistory(); return state.conversations.find(conversation => conversation.sessionId)?.sessionId;
  });
  assert.equal(restored, nativeSession);
  result.cases.push('restart-resumes-same-native-context', 'thinking-choice-survives-restart');

  await page.evaluate(() => { window.location.hash = '#/settings/partners'; });
  await page.getByRole('button', { name: '新增伙伴', exact: true }).click();
  await page.getByRole('button', { name: '邀请本地伙伴', exact: true }).click();
  await page.getByRole('button', { name: 'Google Antigravity（ACP）', exact: true }).click();
  await page.getByRole('button', { name: '检测 Antigravity', exact: true }).click();
  await page.getByText('Antigravity 1.5.24', { exact: true }).waitFor();
  await page.getByRole('button', { name: '选择工作目录', exact: true }).click();
  await page.getByRole('button', { name: '导入已有会话', exact: true }).click();
  await page.getByRole('button', { name: '读取官方会话', exact: true }).click();
  await page.locator('[data-native-session-id]').first().waitFor({ timeout: 90000 });
  const selected = page.locator('[data-native-session-id]');
  for (const button of await selected.all()) if (await button.getAttribute('data-native-session-id') === nativeSession) assert.equal(await button.isDisabled(), true);
  for (const button of await selected.all()) if (await button.getAttribute('data-native-session-id') === externalSessionId) { await button.click(); break; }
  assert.equal(await page.locator('[data-native-session-id][aria-pressed=true]').count(), 1);
  await page.getByLabel('显示名称', { exact: false }).fill('原生会话接回伙伴');
  await page.getByLabel('称呼或 @ 名称', { exact: true }).fill('原生接回');
  await page.getByRole('button', { name: '确认邀请本地伙伴', exact: true }).click();
  await page.getByRole('button', { name: '去和 TA 聊聊', exact: true }).click();
  await send('合成旧会话接回验收：回复之前记住的口令，不调用工具。');
  await settle();
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/旧桥1357/).waitFor();
  result.cases.push('official-session-list-from-settings', 'old-session-context-reconnected-without-private-db');
  await runAntigravitySteeringUi({ page, result, evidence });
  await page.screenshot({ path: path.join(evidence, 'native-stage3-completed.png') });
}
