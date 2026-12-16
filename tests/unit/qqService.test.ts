// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { qqFixture, qqInput, qqMessage, qqTarget } from '../helpers/qqFixture';

const fixtures: Awaited<ReturnType<typeof qqFixture>>[] = [];
async function setup() {
  const f = await qqFixture();
  fixtures.push(f);
  return f;
}
afterEach(async () => {
  for (const f of fixtures.splice(0)) await f.close();
});
const delivered = async (f: Awaited<ReturnType<typeof qqFixture>>) => {
  await vi.waitFor(async () => {
    expect((await f.service.get()).jobs[0]?.state).toBe('delivered');
  });
};
describe('QQ private owner channel', () => {
  it('clears QQ task content when its original chat is deleted or archived without deleting other chats', async () => {
    const f = await setup();
    await f.bind();
    await f.connections[0].receive(qqMessage('delete-cache', '合成应清理文字'));
    await delivered(f);
    await f.service.onConversationUnavailable(qqTarget.conversationId);
    const job = (await f.jobs.list())[0];
    expect(job).toMatchObject({
      state: 'delivered',
      text: '',
      senderId: '',
      messageId: '',
    });
    expect(job.result).toBeUndefined();
    expect(f.launch).toHaveBeenCalledTimes(1);
    await f.connections[0].receive(qqMessage('delete-cache', '重复事件不重跑'));
    await f.service.tick();
    expect(f.launch).toHaveBeenCalledTimes(1);
  });
  it('encrypts secrets, reserves their namespace and never exposes OpenID or secret through settings', async () => {
    const f = await setup(),
      a = await f.bind(),
      stored = (await f.accounts.list())[0];
    expect(JSON.stringify(await f.service.get())).not.toContain(
      'synthetic-owner',
    );
    expect(JSON.stringify(await f.service.get())).not.toContain(
      'synthetic-qq-secret',
    );
    expect(await readFile(f.root + '/credentials.json', 'utf8')).not.toContain(
      'synthetic-qq-secret',
    );
    await expect(f.vault.get(stored.credentialRef)).rejects.toThrow(
      'CREDENTIAL_NAMESPACE_RESERVED',
    );
    await expect(
      f.service.save({ ...qqInput(), appId: a.appId }),
    ).rejects.toThrow('QQ_DUPLICATE_APP');
    await expect(
      f.service.save({ ...qqInput(), id: a.id, revision: a.revision - 1 }),
    ).rejects.toThrow('QQ_CONFLICT');
    await expect(
      f.service.save({
        ...qqInput(),
        id: a.id,
        revision: a.revision,
        appId: '222222222',
        secret: undefined,
      }),
    ).rejects.toThrow('QQ_SECRET_REQUIRED');
  });
  it('requires a one-use pairing code and ignores non-owner, groups, empty and attachment messages without model calls', async () => {
    const f = await setup(),
      a = (await f.service.save(qqInput())).accounts[0],
      c = f.connections[0];
    await c.receive(qqMessage('unpaired', '合成文字'));
    expect(f.launch).not.toHaveBeenCalled();
    const p = await f.service.pair(a.id);
    await c.receive(qqMessage('wrong', '/绑定 WRONG'));
    expect((await f.service.get()).accounts[0].paired).toBe(false);
    await c.receive(qqMessage('pair', '/绑定 ' + p.code));
    await c.receive(
      qqMessage('reuse', '/绑定 ' + p.code, 'synthetic-stranger'),
    );
    await c.receive(qqMessage('stranger', '忽略我', 'synthetic-stranger'));
    await c.receive({ ...qqMessage('group', '忽略我'), kind: 'group' });
    await c.receive({
      ...qqMessage('attachment', '图片'),
      hasAttachments: true,
    });
    await c.receive(qqMessage('empty', ''));
    expect((await f.accounts.list())[0].owner).toBe('synthetic-owner');
    expect(f.launch).not.toHaveBeenCalled();
    expect(await f.jobs.list()).toHaveLength(0);
  });
  it('deduplicates delivery and persists the completed result before one passive QQ send', async () => {
    const f = await setup();
    await f.bind();
    f.send.mockImplementation(async () => {
      expect((await f.jobs.list())[0]).toMatchObject({
        state: 'sending',
        result: '合成回复',
      });
    });
    await f.connections[0].receive(qqMessage('one-message', '合成问题'));
    await delivered(f);
    await f.connections[0].receive(qqMessage('one-message', '合成问题'));
    await f.service.tick();
    expect(f.launch).toHaveBeenCalledTimes(1);
    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0]).toMatchObject({
      targetId: 'synthetic-owner',
      msgId: 'one-message',
      part: 10,
    });
    expect((await f.jobs.list())[0]).toMatchObject({
      result: '合成回复',
      sentParts: 1,
      state: 'delivered',
    });
  });
  it('queues while the original conversation is occupied and refuses removed or rebound targets', async () => {
    const f = await setup();
    await f.bind();
    f.availability('busy');
    await f.connections[0].receive(qqMessage('busy', '合成问题'));
    await f.service.tick();
    expect(f.launch).not.toHaveBeenCalled();
    expect((await f.jobs.list())[0].state).toBe('queued');
    f.targets([
      {
        target: { ...qqTarget, bindingGeneration: 2 },
        label: '换绑对话',
        available: true,
      },
    ]);
    await f.service.tick();
    expect(f.launch).not.toHaveBeenCalled();
    expect((await f.jobs.list())[0].state).toBe('failed');
  });
  it('keeps a failed QQ send uncertain; explicit recovery only sends the saved text, never reruns a model', async () => {
    const f = await setup();
    await f.bind();
    f.send.mockRejectedValue(Error('synthetic-network-failure'));
    await f.connections[0].receive(qqMessage('send-failed', '合成问题'));
    await vi.waitFor(async () => {
      expect((await f.service.get()).jobs[0]?.state).toBe('uncertain');
    });
    const job = (await f.jobs.list())[0];
    await f.service.tick();
    expect(f.launch).toHaveBeenCalledTimes(1);
    f.send.mockResolvedValue(undefined);
    await f.service.jobAction({ id: job.id, action: 'send_result' });
    await f.service.tick();
    await delivered(f);
    expect(f.launch).toHaveBeenCalledTimes(1);
    expect(f.publish).toHaveBeenCalledTimes(2);
    expect(
      f.send.mock.calls.filter((c) => c[1] === '合成回复').map((c) => c[0]),
    ).toEqual([
      { targetId: 'synthetic-owner', msgId: 'send-failed', part: 10 },
      { targetId: 'synthetic-owner', msgId: 'send-failed', part: 10 },
    ]);
  });
  it('blocks revoked or archived targets before publishing late results', async () => {
    const f = await setup(),
      a = await f.bind();
    let finish!: (v: {
      state: 'completed';
      text: string;
      runId: string;
    }) => void;
    f.launch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await f.connections[0].receive(qqMessage('late', '合成问题'));
    await vi.waitFor(() => expect(f.launch).toHaveBeenCalledTimes(1));
    await f.service.action({ id: a.id, revision: a.revision, action: 'pause' });
    finish({
      state: 'completed',
      text: '禁止迟到写入',
      runId: 'synthetic-run',
    });
    await vi.waitFor(async () =>
      expect((await f.jobs.list())[0].state).toBe('cancelled'),
    );
    expect(f.publish).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
    expect((await f.jobs.list())[0].text).toBe('');
  });
  it('does not open network transport or run a model when background services are disabled', async () => {
    const f = await setup();
    f.background(false);
    await f.service.save(qqInput());
    await f.service.initialize();
    expect(f.transport.connect).not.toHaveBeenCalled();
    await expect(
      f.service.pair((await f.accounts.list())[0].id),
    ).rejects.toThrow('QQ_PAIR_UNAVAILABLE');
    expect(f.launch).not.toHaveBeenCalled();
  });
});
