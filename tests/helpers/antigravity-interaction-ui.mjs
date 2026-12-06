/* global window */
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';

export async function runAntigravityInteractionUi({ page, result, evidence }) {
  const input = page.locator('form.composer textarea').first();
  const send = async text => { await input.fill(text); await page.getByRole('button', { name: '发送', exact: true }).click(); };
  const stopped = () => page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ state: 'hidden', timeout: 180000 });
  await send('合成原生提问验收：请使用你原生的交互式提问工具，让我在蓝色、绿色两个选项中选一个，等待我的回答后只回复选中的颜色和FORM-5729。不要调用 MCP 或命令，不要写文件，不要用普通聊天文字代替交互式工具。');
  const form = page.locator('.timeline-user-input-card');
  await form.waitFor({ timeout: 90000 });
  await form.getByRole('radio', { name: /绿色/ }).check();
  await form.getByRole('button', { name: '提交回答', exact: true }).click();
  await stopped();
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/绿色.*FORM-5729/).waitFor();
  result.cases.push('native-question-labelled-options-exact-answer');

  await send('合成拒绝提问验收：请用原生交互式提问工具问我“合成配色用蓝色还是绿色”。如果用户不回答、拒绝或取消，不要再次追问，只回复DECLINED-4618。不要使用其他工具。');
  await form.waitFor({ timeout: 90000 });
  await form.getByRole('button', { name: '暂不回答', exact: true }).click();
  await stopped();
  await page.locator('.message-row:not(.message-row--mine)').last().getByText(/DECLINED-4618/).waitFor();
  result.cases.push('native-question-decline-roundtrip');

  await send('合成取消提问验收：请用原生交互式提问工具问我“合成卡片选蓝色还是绿色”，等待我的回答。不要使用其他工具。');
  await form.waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: '停止当前任务', exact: true }).click();
  await stopped(); await form.waitFor({ state: 'hidden' });
  result.cases.push('native-question-stop-cancels-pending-form');
  await runAntigravitySteeringUi({ page, result, evidence });
  await page.screenshot({ path: path.join(evidence, 'native-interactions-completed.png') });
}

export async function runAntigravitySteeringUi({ page, result, evidence }) {
  const input = page.locator('form.composer textarea').first();
  await page.evaluate(() => {
    window.__agyGuidanceAudit = [];
    window.__agyGuidanceUnsubscribe = window.asteriumAgents.onEvent(event => {
      if (window.__agyGuidanceAudit.length < 2000) window.__agyGuidanceAudit.push({ type: event.type, runId: event.runId, sessionId: event.sessionId });
    });
  });
  await input.fill('合成实时插话验收：请使用 PowerShell 运行且仅运行 Start-Sleep -Seconds 5，等待命令结束之后只回复ORIGINAL-1234。不要读写文件，不要调用网络，不要运行其他命令。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const approval = page.locator('.timeline-authorization-card'); await approval.waitFor({ timeout: 90000 });
  const before = await page.evaluate(() => window.__agyGuidanceAudit.findLast(event => event.type === 'authorization.requested'));
  assert.ok(before?.runId);
  await input.fill('合成中途补充：最终只回复STEER-9357，不再回复原来的口令，也不要调用新的工具。');
  await page.getByRole('button', { name: '暂存中途消息', exact: true }).click();
  const card = page.getByRole('region', { name: '待发送的中途消息' });
  assert.equal(await card.getByRole('button', { name: '发送', exact: true }).isDisabled(), true);
  await approval.locator('button[data-native-option-kind="allow_once"]').click();
  await card.getByRole('button', { name: '发送', exact: true }).click();
  await page.locator(`[id="chat-message-assistant-${before.runId}"]`).getByText(/STEER-9357/).last().waitFor({ timeout: 180000 });
  await page.getByRole('button', { name: '停止当前任务', exact: true }).waitFor({ state: 'hidden', timeout: 90000 });
  await card.waitFor({ state: 'hidden' });
  // The completed UI event precedes its asynchronous history checkpoint.
  await page.waitForFunction(async runId => {
    const state = await window.asteriumConversations.openHistory();
    return state.conversations.some(conversation => conversation.messages.some(message => message.runId === runId && message.isGuidance && message.guidanceState === 'applied')
      && conversation.messages.some(message => message.runId === runId && !message.isGuidance && message.content === 'STEER-9357' && message.runState === 'completed'));
  }, before.runId, { timeout: 15000 });
  const after = await page.evaluate(async runId => {
    const state = await window.asteriumConversations.openHistory();
    return state.conversations.find(conversation => conversation.messages.some(message => message.runId === runId && message.isGuidance));
  }, before.runId);
  const audit = await page.evaluate(() => { window.__agyGuidanceUnsubscribe(); return window.__agyGuidanceAudit; });
  if (evidence) await writeFile(path.join(evidence, 'steering-audit.json'), JSON.stringify({ before, after, audit }, null, 2));
  const guidance = after.messages.filter(message => message.isGuidance && message.runId === before.runId);
  assert.equal(guidance.length, 1); assert.equal(guidance[0].guidanceState, 'applied');
  assert.equal(guidance[0].runId, before.runId);
  const replyIndex = after.messages.findIndex(message => !message.isGuidance && message.runId === before.runId && message.content.includes('STEER-9357'));
  assert.ok(replyIndex > after.messages.indexOf(guidance[0]), 'native reply must remain after the submitted guidance row');
  assert.equal(after.messages[replyIndex].runState, 'completed');
  assert.equal(audit.filter(event => event.type === 'message.accepted').length, 1);
  assert.equal(audit.filter(event => event.type === 'run.completed').length, 1);
  assert.equal(audit.filter(event => event.type === 'guidance.applied').length, 1);
  assert.ok(audit.every(event => !event.runId || event.runId === before.runId));
  result.cases.push('native-steering-same-run-complete-reply-order', 'native-steering-blocked-during-approval');
}
