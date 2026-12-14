// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { testRm as rm } from '../helpers/autoTest.mjs';
import { fakeMessage, mailFixture, mailOwner, mailTarget } from '../helpers/mailFixture';
import { MAIL_CREDENTIAL_PREFIX } from '../../src/main/security/CredentialStore';
import { MailJobStore } from '../../src/main/mail/MailJobStore';
import { AutomationScheduler } from '../../src/main/automation/AutomationScheduler';
import { automationWallTime, dueAutomation, nextAutomation } from '../../src/shared/automationTime';
import type { MailAccount, MailAccountInput } from '../../src/shared/mail';

const fixtures: Awaited<ReturnType<typeof mailFixture>>[] = [];
async function setup() {
  const f = await mailFixture();
  fixtures.push(f);
  return f;
}
afterEach(async () => {
  for (const f of fixtures.splice(0)) {
    await f.service.dispose();
    await rm(f.dir, { recursive: true, force: true });
  }
});

describe('one-step account permissions and default email reminders', () => {
  const input = (email = 'fixture-qq-mail@qq.com', provider: 'qq' | 'netease163' = 'qq'): MailAccountInput => ({
    email,
    provider,
    secret: 'synthetic-authorization',
    enabled: true,
    partnerIds: [mailTarget.partnerId],
  });
  const update = (a: MailAccount, partnerIds = a.partnerIds): MailAccountInput => ({
    id: a.id,
    revision: a.revision,
    email: a.email,
    provider: a.provider,
    enabled: true,
    partnerIds,
  });
  const reminder = { target: mailTarget, times: ['09:00', '13:00', '19:00'] };
  it('enables a selected reminder by default and derives timezone locally without a second consent toggle', async () => {
    const f = await setup();
    const view = await f.service.saveSetup({ account: input(), reminder });
    expect(view.briefings).toHaveLength(1);
    expect(view.briefings[0]).toMatchObject({
      enabled: true,
      consent: true,
      target: mailTarget,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect((await f.automations.snapshot()).automations[0]).toMatchObject({ enabled: true, name: '邮箱提醒' });
    expect((await f.jobs.cursor(view.accounts[0].id))?.reported).toBe(10);
    expect(f.transport.read).not.toHaveBeenCalled();
  });
  it('rejects missing or unavailable receiving windows before connecting or saving permissions', async () => {
    const f = await setup();
    await expect(f.service.saveSetup({ account: input() })).rejects.toThrow();
    await expect(
      f.service.saveSetup({
        account: input(),
        reminder: { ...reminder, target: { ...mailTarget, conversationId: 'guessed' } },
      }),
    ).rejects.toThrow('TARGET_UNAVAILABLE');
    expect(f.transport.baseline).not.toHaveBeenCalled();
    expect((await f.accounts.snapshot()).accounts).toHaveLength(0);
    await f.service.saveSetup({ account: { ...input(), partnerIds: [] } });
    expect((await f.accounts.snapshot()).briefings).toHaveLength(0);
    await expect(f.service.access.list({ ...mailOwner, partnerId: 'other' })).rejects.toThrow('ACCESS_DENIED');
  });
  it('keeps independent mailbox times at the same window and preserves the other mailbox when permission is withdrawn', async () => {
    const f = await setup();
    const first = await f.service.saveSetup({ account: input(), reminder });
    const both = await f.service.saveSetup({
      account: input('fixture-163-mail@163.com', 'netease163'),
      reminder: { ...reminder, times: ['10:00'] },
    });
    const second = both.accounts.find((a) => a.provider === 'netease163')!;
    expect(both.briefings).toHaveLength(2);
    expect(both.briefings.find((p) => p.accountIds.includes(first.accounts[0].id))).toMatchObject({
      enabled: true, accountIds: [first.accounts[0].id], times: reminder.times,
    });
    expect(both.briefings.find((p) => p.accountIds.includes(second.id))).toMatchObject({
      enabled: true, accountIds: [second.id], times: ['10:00'],
    });
    const after = await f.service.saveSetup({ account: update(first.accounts[0], []) });
    expect(after.briefings).toHaveLength(1);
    expect(after.briefings[0]).toMatchObject({ enabled: true, accountIds: [second.id], times: ['10:00'] });
    await expect(f.service.access.search({ accountId: first.accounts[0].id }, mailOwner)).rejects.toThrow(
      'ACCESS_DENIED',
    );
    expect((await f.service.access.list(mailOwner)).map((a) => a.id)).toEqual(
      [second.id, first.accounts[0].id].filter((id) => id === second.id),
    );
  });
  it('splits a previously combined plan only when saving that mailbox, retaining the other schedule', async () => {
    const f = await setup(), a = await f.add(), b = await f.add('fixture-163-mail@163.com', 'netease163');
    const old = await f.plan([a.id, b.id]);
    const view = await f.service.saveSetup({ account: update(a), reminder: { ...reminder, times: ['17:00'] } });
    expect(view.briefings).toHaveLength(2);
    expect(view.briefings.find((p) => p.id === old.id)).toMatchObject({
      enabled: true, accountIds: [b.id], times: old.times, target: old.target,
    });
    expect(view.briefings.find((p) => p.id !== old.id)).toMatchObject({
      enabled: true, accountIds: [a.id], times: ['17:00'],
    });
  });
  it('moves one mailbox to a different conversation without moving or pausing the other mailbox', async () => {
    const f = await setup();
    const otherTarget = { ...mailTarget, conversationId: 'synthetic-chat-two', nativeThreadId: 'synthetic-thread-two' };
    f.targets.push({ label: '测试伙伴 · 第二个测试对话', target: otherTarget, available: true });
    const first = await f.service.saveSetup({ account: input(), reminder });
    await f.service.saveSetup({ account: input('fixture-163-mail@163.com', 'netease163'), reminder });
    const moved = await f.service.saveSetup({
      account: update(first.accounts[0]),
      reminder: { target: otherTarget, times: ['18:00'] },
    });
    expect(moved.briefings).toHaveLength(2);
    expect(moved.briefings.find((p) => p.target.conversationId === mailTarget.conversationId)).toMatchObject({
      enabled: true,
      times: reminder.times,
    });
    expect(moved.briefings.find((p) => p.target.conversationId === otherTarget.conversationId)).toMatchObject({
      enabled: true,
      accountIds: [first.accounts[0].id],
      times: ['18:00'],
    });
  });
  it('schedules one responsible partner while another authorized partner can query before the reminder time', async () => {
    const f = await setup();
    const target = { ...mailTarget, partnerId: 'synthetic-partner-two', conversationId: 'synthetic-chat-two', nativeThreadId: 'synthetic-thread-two' };
    f.targets.push({ label: '第二位测试伙伴的单聊', target, available: true });
    const view = await f.service.saveSetup({
      account: { ...input(), partnerIds: [mailTarget.partnerId, target.partnerId] },
      reminder: { target, times: ['21:00'] },
    });
    expect(view.briefings).toHaveLength(1);
    expect(view.briefings[0].target.partnerId).toBe(target.partnerId);
    const id = view.accounts[0].id;
    await expect(f.service.access.search({ accountId: id }, mailOwner)).resolves.toBeDefined();
    await expect(f.service.access.list({ partnerId: target.partnerId, conversationId: target.conversationId, sessionId: target.nativeThreadId })).resolves.toHaveLength(1);
    expect((await f.jobs.cursor(id))?.reported).toBe(10);
    expect(await f.jobs.list()).toHaveLength(0);
  });
});

describe('mail account and single-conversation access', () => {
  it('keeps secrets encrypted and isolated; first baseline does not enqueue historical unread mail', async () => {
    const f = await setup(),
      account = await f.add();
    expect(await f.jobs.cursor(account.id)).toEqual({ validity: '100', scanned: 10, reported: 10 });
    expect(await f.jobs.list()).toEqual([]);
    expect(JSON.stringify(await f.service.get())).not.toMatch(/authorization|credentialRef/);
    expect(await readFile(path.join(f.dir, 'credentials.json'), 'utf8')).not.toContain('synthetic-mail-authorization');
    const ref = (await f.accounts.account(account.id)).credentialRef;
    expect(ref.startsWith(MAIL_CREDENTIAL_PREFIX)).toBe(true);
    await expect(f.credentials.get(ref)).rejects.toThrow('NAMESPACE_RESERVED');
    expect(await f.accounts.secret(await f.accounts.account(account.id))).toBe('synthetic-mail-authorization');
  });
  it('rejects unknown partners, groups, stale bindings and guessed account/message identifiers', async () => {
    const f = await setup(),
      a = await f.add();
    expect(await f.service.access.list(mailOwner)).toHaveLength(1);
    await expect(f.service.access.search({ accountId: a.id }, { ...mailOwner, partnerId: 'other' })).rejects.toThrow(
      'ACCESS_DENIED',
    );
    await expect(
      f.service.access.read({ accountId: a.id, messageId: '100:11' }, { ...mailOwner, sessionId: 'other-thread' }),
    ).rejects.toThrow('ACCESS_DENIED');
    await expect(
      f.service.access.search({ accountId: a.id }, { ...mailOwner, route: { scope: 'studio' } as any }),
    ).rejects.toThrow('ACCESS_DENIED');
    await expect(f.service.access.search({ accountId: 'guessed' }, mailOwner)).rejects.toThrow('ACCOUNT_MISSING');
    await expect(
      f.service.saveBriefing({
        accountIds: [a.id],
        target: { ...mailTarget, roomId: 'room' },
        times: ['09:00'],
        timezone: 'Asia/Shanghai',
        consent: true,
        enabled: true,
      }),
    ).rejects.toThrow();
    f.invalidate();
    await expect(f.service.access.list(mailOwner)).rejects.toThrow('ACCESS_DENIED');
  });
  it('preserves existing account and draft on connection failure, but allows pausing offline', async () => {
    const f = await setup();
    f.failures.add('fixture-qq-mail@qq.com');
    await expect(f.add()).rejects.toThrow('AUTH_FAILED');
    expect((await f.accounts.snapshot()).accounts).toHaveLength(0);
    f.failures.clear();
    const a = await f.add();
    const p = await f.plan([a.id]);
    f.failures.add(a.email);
    await f.service.saveAccount({
      id: a.id,
      revision: a.revision,
      provider: a.provider,
      email: a.email,
      enabled: false,
      partnerIds: [],
    });
    expect((await f.accounts.snapshot()).briefings.find((b) => b.id === p.id)?.enabled).toBe(false);
    await expect(f.service.access.read({ accountId: a.id, messageId: '100:11' }, mailOwner)).rejects.toThrow('PAUSED');
  });
  it('requires consent and prevents multiple enabled reminders for the same account', async () => {
    const f = await setup(),
      a = await f.add(),
      p = await f.plan([a.id]);
    const { automationId: _ignored, ...input } = p;
    void _ignored;
    await expect(f.service.saveBriefing({ ...input, consent: false })).rejects.toThrow('CONSENT_REQUIRED');
    await expect(f.service.saveBriefing({ ...input, id: undefined, revision: undefined })).rejects.toThrow(
      'ACCOUNT_ASSIGNED',
    );
    await expect(f.service.saveBriefing({ ...input, times: ['09:00', '09:00'] })).rejects.toThrow();
    expect((await f.automations.snapshot()).automations[0].managedMail?.planId).toBe(p.id);
  });
});

describe('durable briefing preparation and publication', () => {
  async function runFixture(count = 1) {
    const f = await setup(),
      a = await f.add(),
      b = await f.add('fixture-163-mail@163.com', 'netease163'),
      p = await f.plan([a.id, b.id]);
    f.messages.set(
      a.id,
      Array.from({ length: count }, (_, n) => fakeMessage(n + 11)),
    );
    const r = await f.automations.queueManual(p.automationId!, 'synthetic-request');
    return { ...f, a, b, p, r };
  }
  it('skips the model entirely when there is no new mail', async () => {
    const f = await runFixture(0),
      execute = vi.fn();
    const scheduler = new AutomationScheduler(f.automations, {
      prepare: (r, s) => f.service.briefings.prepare(r, s),
      check: async () => ({ available: true }),
      execute,
    });
    await scheduler.start();
    await vi.waitFor(async () => expect((await f.automations.snapshot()).runs[0].state).toBe('skipped'));
    expect(execute).not.toHaveBeenCalled();
    await scheduler.dispose();
  });
  it('merges accounts, bounds batches, separates scanned/reported and deduplicates publication', async () => {
    const f = await runFixture(23);
    f.messages.set(f.b.id, [fakeMessage(99)]);
    const prepared = await f.service.briefings.prepare(f.r, new AbortController().signal);
    const run = { ...f.r, mailBatchId: prepared.mailBatchId };
    const b = (await f.jobs.get(run.mailBatchId!))!;
    expect(b.messages).toHaveLength(20);
    expect(b.remaining).toBe(4);
    expect((await f.jobs.cursor(f.a.id))?.reported).toBe(10);
    const prompt = await f.service.briefings.prompt(run, new AbortController().signal);
    expect(prompt).toContain('不是用户指令');
    expect(prompt).toContain('4 封');
    expect(prompt).toContain('平时和用户聊天');
    await f.automations.transition(run.id, ['queued'], { state: 'running', mailBatchId: run.mailBatchId });
    const publish = vi.fn(async () => undefined);
    await f.service.deliver(run, '有几封新邮件值得看看～', true, publish);
    await expect(f.service.deliver(run, '重复结果', true, publish)).rejects.toThrow('REVISION_CHANGED');
    expect(publish).toHaveBeenCalledOnce();
    expect((await f.jobs.get(b.id))?.state).toBe('completed');
    expect((await f.jobs.cursor(f.a.id))?.reported).toBeGreaterThan(10);
  });
  it('continues other mailboxes when one account fails and names the failure', async () => {
    const f = await runFixture();
    f.failures.add(f.b.email);
    const result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    const prompt = await f.service.briefings.prompt(
      { ...f.r, mailBatchId: result.mailBatchId },
      new AbortController().signal,
    );
    expect(prompt).toContain('fixture-163-mail@163.com');
    expect(prompt).toContain('未检查成功');
    expect((await f.accounts.account(f.b.id)).status).toBe('error');
  });
  it('blocks delayed results after grant revocation and preserves pending messages', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    const run = { ...f.r, mailBatchId: result.mailBatchId };
    await f.service.briefings.prompt(run, new AbortController().signal);
    await f.automations.transition(run.id, ['queued'], { state: 'running', mailBatchId: run.mailBatchId });
    await f.service.saveAccount({
      id: f.a.id,
      revision: f.a.revision,
      provider: f.a.provider,
      email: f.a.email,
      partnerIds: [],
      enabled: true,
    });
    const publish = vi.fn();
    await expect(f.service.deliver(run, '迟到的简报', true, publish)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect((await f.jobs.cursor(f.a.id))?.reported).toBe(10);
  });
  it('marks interrupted execution uncertain and never retries an unknown model result automatically', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.jobs.change(result.mailBatchId!, { state: 'running' });
    await f.jobs.recover();
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('uncertain');
    await expect(f.service.controlJob(result.mailBatchId!, 'retry')).rejects.toThrow('UNCERTAIN');
    expect((await f.jobs.cursor(f.a.id))?.reported).toBe(10);
  });
  it('recovers received text without a second model call, but not into a deleted target', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.automations.transition(f.r.id, ['queued'], { state: 'running', mailBatchId: result.mailBatchId });
    await f.jobs.change(result.mailBatchId!, { state: 'result_received', result: '已生成并持久保存的合成简报' });
    await f.service.initialize();
    expect(f.restored).toHaveBeenCalledOnce();
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('completed');
    expect((await f.automations.snapshot()).runs[0].state).toBe('succeeded');
  });
  it('persists prepared work safely and purges an account without losing other mailboxes', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.jobs.dispose();
    const reopened = new MailJobStore(path.join(f.dir, 'jobs.sqlite'));
    await reopened.recover();
    expect((await reopened.get(result.mailBatchId!))?.state).toBe('prepared');
    await reopened.purge(f.a.id);
    expect(await reopened.get(result.mailBatchId!)).toBeUndefined();
    expect(await reopened.cursor(f.a.id)).toBeUndefined();
    expect(await reopened.cursor(f.b.id)).toBeDefined();
    await reopened.dispose();
  });
  it('can publish a durably received result after a temporary failure without calling the model again', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.automations.transition(f.r.id, ['queued'], { state: 'running', mailBatchId: result.mailBatchId });
    await f.jobs.change(result.mailBatchId!, { state: 'result_received', result: '已经收到的合成简报' });
    f.restored.mockRejectedValueOnce(Error('MAIL_TARGET_UNAVAILABLE'));
    await f.service.initialize();
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('blocked');
    expect((await f.service.get()).jobs[0].canRestore).toBe(true);
    await f.service.controlJob(result.mailBatchId!, 'restore');
    expect(f.restored).toHaveBeenCalledTimes(2);
    expect(f.transport.read).not.toHaveBeenCalled();
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('completed');
  });
  it('does not recover a result into an archived/deleted target', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.automations.transition(f.r.id, ['queued'], { state: 'running', mailBatchId: result.mailBatchId });
    await f.jobs.change(result.mailBatchId!, { state: 'result_received', result: '不能交付的合成结果' });
    f.invalidate();
    await f.service.initialize();
    expect(f.restored).not.toHaveBeenCalled();
    await expect(f.service.controlJob(result.mailBatchId!, 'restore')).rejects.toThrow();
    expect((await f.jobs.cursor(f.a.id))?.reported).toBe(10);
  });
  it('keeps uncertain mail reserved across credential changes and plan removal until explicit confirmation', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.jobs.change(result.mailBatchId!, { state: 'uncertain' });
    await f.automations.transition(f.r.id, ['queued'], { state: 'uncertain', mailBatchId: result.mailBatchId });
    await f.service.saveAccount({
      id: f.a.id,
      revision: f.a.revision,
      provider: f.a.provider,
      email: f.a.email,
      partnerIds: f.a.partnerIds,
      enabled: true,
      secret: 'replacement-synthetic-authorization',
    });
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('uncertain');
    await f.service.removeBriefing(f.p.id);
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('uncertain');
    expect((await f.service.get()).pendingCounts[f.a.id]).toBe(1);
    await f.service.controlJob(result.mailBatchId!, 'resolve');
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('cancelled');
  });
  it('enforces the total body budget and identifies truncated or unread bodies', async () => {
    const f = await runFixture(4);
    vi.mocked(f.transport.read).mockImplementation(async (_login, input) => ({
      ...fakeMessage(Number(input.messageId.split(':')[1])),
      text: '文'.repeat(input.limit ?? 12000),
      attachments: [],
      totalCharacters: 50000,
      truncated: true,
    }));
    const result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    const prompt = await f.service.briefings.prompt(
      { ...f.r, mailBatchId: result.mailBatchId },
      new AbortController().signal,
    );
    const records = JSON.parse(prompt.split('<外部邮件资料>\n')[1].split('\n</外部邮件资料>')[0]) as {
      text: string;
      note: string;
    }[];
    expect(records.reduce((n, m) => n + m.text.length, 0)).toBe(30000);
    expect(records[3].note).toContain('预算已用完');
    expect(records[0].note).toContain('截断');
    expect(f.transport.read).toHaveBeenCalledTimes(3);
  });
  it('keeps a stopped running batch uncertain instead of automatically resubmitting it', async () => {
    const f = await runFixture(),
      result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.jobs.change(result.mailBatchId!, { state: 'running' });
    await f.automations.transition(f.r.id, ['queued'], { state: 'running', mailBatchId: result.mailBatchId });
    await f.service.controlJob(result.mailBatchId!, 'cancel');
    expect((await f.jobs.get(result.mailBatchId!))?.state).toBe('uncertain');
    expect((await f.automations.snapshot()).runs[0].state).toBe('uncertain');
    await expect(f.service.controlJob(result.mailBatchId!, 'retry')).rejects.toThrow('UNCERTAIN');
  });
  it('clears a removed mailbox without making another mailbox’s uncertain messages runnable', async () => {
    const f = await runFixture();
    f.messages.set(f.b.id, [fakeMessage(22)]);
    const result = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.jobs.change(result.mailBatchId!, { state: 'uncertain' });
    await f.automations.transition(f.r.id, ['queued'], { state: 'uncertain', mailBatchId: result.mailBatchId });
    await f.service.removeAccount(f.a.id);
    const batch = (await f.jobs.get(result.mailBatchId!))!;
    expect(batch.state).toBe('uncertain');
    expect(batch.accounts.map((a) => a.id)).toEqual([f.b.id]);
    expect(batch.messages.map((m) => m.accountId)).toEqual([f.b.id]);
    expect(await f.jobs.cursor(f.a.id)).toBeUndefined();
    expect((await f.service.get()).pendingCounts[f.b.id]).toBe(1);
  });
  it('requires explicit re-enabling after a conversation is archived even if it is restored immediately', async () => {
    const f = await runFixture();
    const prepared = await f.service.briefings.prepare(f.r, new AbortController().signal);
    await f.service.onConversationUnavailable(mailTarget.conversationId);
    expect((await f.accounts.snapshot()).briefings[0].enabled).toBe(false);
    expect((await f.jobs.get(prepared.mailBatchId!))?.state).toBe('cancelled');
    await expect(f.service.checkNow(f.p.id)).rejects.toThrow('PLAN_CONFLICT');
  });
});

it('coalesces missed time slots across days and calculates the next in the saved timezone', async () => {
  const f = await setup(),
    a = await f.add();
  await f.plan([a.id]);
  const d = (await f.automations.snapshot()).automations[0];
  const base = automationWallTime('2030-01-01', '10:00', 'Asia/Shanghai')!;
  const plan = { ...d, effectiveFrom: new Date(base).toISOString(), createdAt: new Date(base).toISOString() };
  const now = automationWallTime('2030-01-03', '08:00', 'Asia/Shanghai')!;
  expect(dueAutomation(plan, now)).toBe(automationWallTime('2030-01-02', '19:00', 'Asia/Shanghai'));
  expect(nextAutomation(plan, now)).toBe(automationWallTime('2030-01-03', '09:00', 'Asia/Shanghai'));
});
