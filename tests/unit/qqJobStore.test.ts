// @vitest-environment node
import { afterEach, expect, it } from 'vitest';
import { qqFixture, qqTarget } from '../helpers/qqFixture';
const fixtures: Awaited<ReturnType<typeof qqFixture>>[] = [];
afterEach(async () => {
  for (const f of fixtures.splice(0)) await f.close();
});
it('recovers received replies without rerunning and marks interrupted model/send work uncertain', async () => {
  const f = await qqFixture();
  fixtures.push(f);
  for (const state of [
    'queued',
    'starting',
    'running',
    'waiting_approval',
    'result_received',
    'result_saved',
    'sending',
  ] as const)
    await f.jobs.add({
      id: state,
      botId: 'synthetic-bot',
      revision: 1,
      target: { ...qqTarget, conversationId: state },
      senderId: 'synthetic-owner',
      messageId: state,
      text: '合成输入',
      createdAt: new Date().toISOString(),
      state,
      sentParts: 0,
    });
  await f.jobs.recover();
  expect((await f.jobs.ready()).map((j) => j.id).sort()).toEqual(
    ['queued', 'result_received', 'result_saved'].sort(),
  );
  for (const id of ['starting', 'running', 'waiting_approval', 'sending'])
    expect((await f.jobs.get(id))?.state).toBe('uncertain');
  expect(
    await f.jobs.change('running', ['queued'], { state: 'starting' }),
  ).toBeUndefined();
});
it('considers each receiving window so a busy conversation cannot starve another bot', async () => {
  const f = await qqFixture();
  fixtures.push(f);
  for (let i = 0; i < 100; i++)
    await f.jobs.add({
      id: 'synthetic-a-' + i,
      botId: 'synthetic-bot-a',
      revision: 1,
      target: qqTarget,
      senderId: 'synthetic-owner',
      messageId: 'a-' + i,
      text: '合成',
      createdAt: new Date(i).toISOString(),
      state: 'queued',
      sentParts: 0,
    });
  await f.jobs.add({
    id: 'synthetic-b',
    botId: 'synthetic-bot-b',
    revision: 1,
    target: { ...qqTarget, conversationId: 'synthetic-other-chat' },
    senderId: 'synthetic-owner-b',
    messageId: 'b',
    text: '合成',
    createdAt: new Date().toISOString(),
    state: 'queued',
    sentParts: 0,
  });
  expect((await f.jobs.ready()).map((j) => j.id)).toEqual([
    'synthetic-a-0',
    'synthetic-b',
  ]);
});
