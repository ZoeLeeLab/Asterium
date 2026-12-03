import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { testRm } from '../helpers/autoTest.mjs';
import { PartnerDelegation } from '../../src/main/runtime/PartnerDelegation';
import { AtomicJsonStore } from '../../src/main/storage/AtomicJsonStore';

const owner = { conversationId: 'c1', partnerId: 'origin', turnId: 'turn', messageId: 'message' };

it('reuses conversation views and invalidates only affected lists after a durable change', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'delegation-cache-'));
  const filename = path.join(root, 'tasks.json');
  const batchId = randomUUID();
  await writeFile(filename, JSON.stringify({ version: 1, batches: [{
    ...owner, id: batchId, requestId: 'cache-fixture', createdAt: 1,
    tasks: [{
      id: randomUUID(), targetPartnerId: 'receiver', instruction: 'Read the fixture.', attachmentIds: ['fixture'],
      attempt: 1, status: 'succeeded', result: 'Fixture result.',
    }],
  }] }));
  const read = vi.spyOn(AtomicJsonStore.prototype, 'readNow');
  const store = new PartnerDelegation(filename, async () => 'unused');
  try {
    const [first] = await store.list(owner.conversationId);
    await store.list('empty-chat');
    first.tasks[0].attachmentIds.push('caller-edit');
    read.mockClear();
    expect((await store.list(owner.conversationId))[0].tasks[0].attachmentIds).toEqual(['fixture']);
    expect(await store.list('empty-chat')).toEqual([]);
    expect(read).not.toHaveBeenCalled();

    const write = vi.spyOn(AtomicJsonStore.prototype, 'writeNow').mockRejectedValueOnce(new Error('Fixture write failed'));
    try {
      await expect(store.claimSummary(batchId, 'running')).rejects.toThrow('Fixture write failed');
    } finally { write.mockRestore(); }
    read.mockClear();
    expect((await store.list(owner.conversationId))[0].summaryState).toBeUndefined();
    expect(read).not.toHaveBeenCalled();

    expect(await store.claimSummary(batchId, 'running')).toBe(true);
    read.mockClear();
    expect(await store.list('empty-chat')).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect((await store.list(owner.conversationId))[0].summaryState).toBe('running');
    expect(read).toHaveBeenCalledOnce();

    const saved = store.finishSummary(batchId, { text: 'Fixture summary.' });
    const followingRead = store.list(owner.conversationId);
    await saved;
    expect((await followingRead)[0]).toMatchObject({ summaryState: 'done', summary: 'Fixture summary.' });
  } finally {
    read.mockRestore();
    store.close();
    await testRm(root, { recursive: true, force: true });
  }
});

it('persists before returning, bounds concurrency and stops foreground waiting without stopping the child', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'delegation-test-'));
  const running = new Map<string, (result: string) => void>();
  const store = new PartnerDelegation(path.join(root, 'tasks.json'), (_batch, task, signal) => new Promise((resolve, reject) => {
    running.set(task.targetPartnerId, resolve);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  try {
    const input = { tasks: ['one', 'one', 'two'].map(targetPartnerId => ({ targetPartnerId, instruction: 'Review this text' })) };
    const batch = await store.submit(owner, 'call1', input);
    expect((await store.submit(owner, 'call1', input)).id).toBe(batch.id);
    await expect(store.submit(owner, 'call2', { tasks: [input.tasks[0]] })).rejects.toThrow('DELEGATION_TURN_LIMIT');
    const second = await store.submit({ ...owner, turnId: 'next' }, 'call1', {
      tasks: ['three', 'four'].map(targetPartnerId => ({ targetPartnerId, instruction: 'Another review' })),
    });
    await vi.waitFor(() => expect([...running.keys()].sort()).toEqual(['one', 'three', 'two']));
    const waiter = store.wait(owner, batch.id, new AbortController().signal);
    expect(store.interruptWait(owner.conversationId)).toBe(true);
    expect(await waiter).toMatchObject({ background: true, pending: true });
    running.get('two')?.('independent result');
    await vi.waitFor(() => expect(running.has('four')).toBe(true));
    expect((await store.list('c1'))[0].tasks[2]).toMatchObject({ status: 'succeeded', result: 'independent result' });
    await store.control('c1', second.tasks[1].id, 'cancel');
    expect((await store.list('c1'))[1].tasks[1].status).toBe('cancelled');
    await store.remove('c1');
    expect(await store.list('c1')).toEqual([]);
  } finally {
    store.close();
    await testRm(root, { recursive: true, force: true });
  }
});

it('uses one turn-wide wait budget and preserves completed results for background claiming', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'delegation-deadline-'));
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  let complete!: (text: string) => void;
  const store = new PartnerDelegation(path.join(root, 'tasks.json'), () => new Promise(resolve => { complete = resolve; }));
  try {
    const batch = await store.submit(owner, 'call', { tasks: [{ targetPartnerId: 'one', instruction: 'Review' }] });
    await vi.waitFor(() => expect(complete).toBeDefined());
    clock.mockReturnValue(now + 120_001);
    expect(await store.wait(owner, batch.id, new AbortController().signal)).toMatchObject({ pending: true, background: true });
    complete('done');
    await vi.waitFor(async () => expect(await store.readySummaries()).toHaveLength(1));
    expect(await store.claimSummary(batch.id, 'running')).toBe(true);
    expect(await store.claimSummary(batch.id, 'foreground')).toBe(false);
    await store.finishSummary(batch.id, { text: 'summary' });
    expect((await store.list('c1'))[0]).toMatchObject({ summaryState: 'done', summary: 'summary' });
  } finally {
    clock.mockRestore();
    store.close();
    await testRm(root, { recursive: true, force: true });
  }
});

it('retains an unconfirmed attachment dispatch across restart without sending again', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'delegation-attachment-uncertain-'));
  const filename = path.join(root, 'tasks.json');
  const execute = vi.fn(async () => { throw new Error('DELEGATION_CHAT_UNCERTAIN'); });
  const store = new PartnerDelegation(filename, execute);
  let reopened: PartnerDelegation | undefined;
  try {
    const input = { tasks: [{ targetPartnerId: 'recipient', instruction: 'Read the sample ZIP', attachmentIds: ['sample-zip'] }] };
    const batch = await store.submit(owner, 'send-file', input, async () => ({
      existingChat: { threadId: 'fixture-thread', message: 'Read the sample ZIP' },
    }));
    const uncertain = { externalAttachment: true, status: 'uncertain', reason: 'DELEGATION_CHAT_UNCERTAIN' };
    await vi.waitFor(async () => expect((await store.list(owner.conversationId))[0].tasks[0]).toMatchObject(uncertain));
    expect(execute).toHaveBeenCalledTimes(1);
    store.close();
    const afterRestart = vi.fn(async () => 'unexpected repeat');
    reopened = new PartnerDelegation(filename, afterRestart);
    expect((await reopened.list(owner.conversationId))[0].tasks[0]).toMatchObject(uncertain);
    await expect(reopened.control(owner.conversationId, batch.tasks[0].id, 'retry')).rejects.toThrow('DELEGATION_RETRY_UNAVAILABLE');
    await reopened.resumeReviews(owner.conversationId);
    expect((await reopened.list(owner.conversationId))[0].tasks[0]).toMatchObject(uncertain);
    expect(afterRestart).not.toHaveBeenCalled();
  } finally {
    store.close();
    reopened?.close();
    await testRm(root, { recursive: true, force: true });
  }
});
