import { randomUUID } from 'node:crypto';
import type { AutomationRun, AutomationTargetOption } from '../../shared/automations';
import { automationTargetKey } from '../../shared/automations';
import {
  mailAccountInputSchema,
  mailBriefingInputSchema,
  mailSetupInputSchema,
  type MailAccountInput,
  type MailBriefingInput,
  type MailSetupInput,
  type MailView,
} from '../../shared/mail';
import type { AutomationStore } from '../automation/AutomationStore';
import type { AutomationScheduler } from '../automation/AutomationScheduler';
import { MailAccessService, type MailOwner } from './MailAccessService';
import { MailBriefingRuntime } from './MailBriefingRuntime';
import type { MailAccountStore, StoredMailAccount } from './MailAccountStore';
import type { MailTransport } from './MailImapClient';
import type { MailJobStore } from './MailJobStore';
import { mailError } from './mailErrors';

interface Options {
  targets(): Promise<AutomationTargetOption[]>;
  supportsPartner(id: string): boolean;
  validConversation(owner: MailOwner): Promise<boolean>;
  backgroundEnabled(): boolean;
  scheduler(): AutomationScheduler | undefined;
  restoreResult(run: AutomationRun, summary: string): Promise<void>;
}
export class MailService {
  readonly access: MailAccessService;
  readonly briefings: MailBriefingRuntime;
  private readonly listeners = new Set<() => void>();
  private mutation = Promise.resolve();
  private closed = false;
  constructor(
    readonly accounts: MailAccountStore,
    readonly jobs: MailJobStore,
    readonly transport: MailTransport,
    private readonly automations: AutomationStore,
    private readonly options: Options,
  ) {
    this.access = new MailAccessService(accounts, transport, options);
    this.briefings = new MailBriefingRuntime(accounts, jobs, this.access, () => this.changed());
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private changed() {
    if (!this.closed) for (const listener of this.listeners) listener();
  }
  private mutate<T>(fn: () => Promise<T>) {
    const result = this.mutation.then(fn, fn);
    this.mutation = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  async initialize() {
    const data = await this.accounts.snapshot();
    if (!data.accounts.length) return;
    await this.jobs.recover();
    for (const plan of data.briefings.filter((p) => p.enabled)) {
      if (
        !(await this.options.validConversation({
          partnerId: plan.target.partnerId,
          conversationId: plan.target.conversationId,
          sessionId: plan.target.nativeThreadId,
        }))
      )
        await this.onConversationUnavailable(plan.target.conversationId);
    }
    const runs = (await this.automations.snapshot()).runs;
    for (const b of await this.jobs.received()) {
      if (b.state !== 'result_received' || !b.result) continue;
      const run = runs.find((r) => r.id === b.runId);
      try {
        if (!run) throw Error('MAIL_JOB_MISSING');
        await this.briefings.validate(run, b);
        await this.options.restoreResult(run, b.result);
        await this.jobs.complete(b.id);
        await this.automations.transition(run.id, ['running', 'waiting_approval', 'uncertain'], {
          state: 'succeeded',
          summary: b.result,
          messageId: 'automation-result:' + run.id,
          changed: true,
        });
      } catch {
        await this.jobs.change(b.id, { state: 'blocked', error: '原对话或授权已变化，已收到的提醒未自动写入。' });
      }
    }
    this.changed();
  }
  async get(): Promise<MailView> {
    const data = await this.accounts.snapshot();
    return {
      accounts: await this.accounts.publicAccounts(),
      briefings: data.briefings,
      targets: (await this.options.targets()).filter(
        (t) => !t.target.roomId && this.options.supportsPartner(t.target.partnerId),
      ),
      jobs: data.accounts.length
        ? (await this.jobs.list()).map((b) => ({
            id: b.id,
            planId: b.planId,
            state: b.state,
            count: b.messages.length,
            remaining: b.remaining,
            error: b.error,
            createdAt: b.createdAt,
            canRestore: Boolean(b.result && ['blocked', 'result_received'].includes(b.state)),
          }))
        : [],
      pendingCounts: data.accounts.length ? await this.jobs.pendingCounts() : {},
      backgroundEnabled: this.options.backgroundEnabled(),
    };
  }
  async testAccount(input: MailAccountInput) {
    try {
      const q = mailAccountInputSchema.parse(input);
      const old = q.id ? await this.accounts.account(q.id) : undefined;
      const secret = q.secret ?? (old ? await this.accounts.secret(old) : undefined);
      if (!secret) throw Error('MAIL_AUTH_FAILED');
      const account: StoredMailAccount = {
        ...q,
        id: q.id ?? 'mail-test-' + randomUUID(),
        revision: q.revision ?? 1,
        credentialRef: '',
        configured: true,
        status: 'unchecked',
      };
      await this.transport.baseline({ account, secret });
      return { ok: true, message: '连接成功，可以只读访问收件箱。' };
    } catch (e) {
      return { ok: false, message: mailError(e) };
    }
  }
  saveAccount(input: MailAccountInput) {
    return this.mutate(() => this.saveAccountNow(input));
  }
  private async saveAccountNow(input: MailAccountInput, notify = true) {
    const q = mailAccountInputSchema.parse(input);
    if (q.partnerIds.some((id) => !this.options.supportsPartner(id))) throw Error('MAIL_ACCESS_DENIED');
    const previous = q.id ? await this.accounts.account(q.id) : undefined;
    if (previous && previous.revision !== q.revision) throw Error('MAIL_ACCOUNT_CONFLICT');
    let verified: { validity: string; uid: number } | undefined;
    if (q.enabled && (!previous || q.secret || !previous.enabled)) {
      const secret = q.secret ?? (previous ? await this.accounts.secret(previous) : undefined);
      if (!secret) throw Error('MAIL_AUTH_FAILED');
      const candidate: StoredMailAccount = {
        id: previous?.id ?? 'mail-test-' + randomUUID(),
        revision: previous?.revision ?? 1,
        provider: q.provider,
        email: q.email,
        enabled: true,
        partnerIds: q.partnerIds,
        configured: true,
        status: 'unchecked',
        credentialRef: previous?.credentialRef ?? '',
      };
      verified = await this.transport.baseline({ account: candidate, secret });
    }
    const account = await this.accounts.save(q);
    this.transport.stop(account.id);
    await this.invalidateAccount(account.id, notify);
    if (!account.enabled) {
      if (notify) this.changed();
      return this.get();
    }
    if (!verified && previous) {
      if (notify) this.changed();
      return this.get();
    }
    try {
      const base = verified!,
        cursor = await this.jobs.cursor(account.id);
      if (!cursor) await this.jobs.baseline(account.id, base.validity, base.uid);
      else if (cursor.validity !== base.validity) throw Error('MAIL_NEEDS_SYNC');
      await this.accounts.status(account.id, 'ready');
    } catch (e) {
      await this.accounts.status(
        account.id,
        e instanceof Error && e.message === 'MAIL_NEEDS_SYNC' ? 'needs_sync' : 'error',
        mailError(e),
      );
      if (notify) this.changed();
      throw e;
    }
    if (notify) this.changed();
    return this.get();
  }
  saveSetup(input: MailSetupInput) {
    return this.mutate(async () => {
      const q = mailSetupInputSchema.parse(input);
      const validateTarget = async () => {
        if (
          q.reminder &&
          !(await this.options.targets()).some(
            (t) =>
              t.available &&
              this.options.supportsPartner(t.target.partnerId) &&
              automationTargetKey(t.target) === automationTargetKey(q.reminder!.target),
          )
        )
          throw Error('MAIL_TARGET_UNAVAILABLE');
      };
      await validateTarget();
      const previous = (await this.accounts.snapshot()).briefings;
      const saved = await this.saveAccountNow({ ...q.account, enabled: true }, false);
      const account = saved.accounts.find((a) => a.email.toLowerCase() === q.account.email.toLowerCase());
      if (!account) throw Error('MAIL_ACCOUNT_MISSING');
      await validateTarget();
      const routing = await this.accounts.configureReminder(
        account.id,
        q.reminder,
        Object.fromEntries(previous.map((p) => [p.id, p.enabled])),
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      for (const plan of [...routing.changed, ...routing.removed]) await this.invalidatePlan(plan.id);
      for (const plan of routing.removed)
        if (plan.automationId) {
          const definition = (await this.automations.snapshot()).automations.find(
            (d) => d.id === plan.automationId && !d.deletedAt,
          );
          if (definition) await this.automations.remove(definition.id, definition.revision);
        }
      for (const plan of routing.changed) await this.syncPlan(plan.id);
      this.changed();
      await this.options.scheduler()?.tick();
      return this.get();
    });
  }
  private async invalidateAccount(id: string, syncAutomations = true) {
    const data = await this.accounts.snapshot();
    const affected = data.briefings.filter((p) => p.accountIds.includes(id));
    for (const p of affected) {
      const eligible = p.accountIds.every((id) => {
        const a = data.accounts.find((a) => a.id === id);
        return a?.enabled && a.partnerIds.includes(p.target.partnerId);
      });
      if (!eligible && p.enabled) await this.accounts.pausePlan(p.id);
      else await this.accounts.revisePlan(p.id);
      await this.invalidatePlan(p.id);
      if (syncAutomations) await this.syncPlan(p.id);
    }
  }
  private async invalidatePlan(id: string) {
    const batches = await this.jobs.forPlan(id);
    for (const run of (await this.automations.snapshot()).runs)
      if (
        run.definition.managedMail?.planId === id &&
        ['queued', 'preparing', 'starting', 'running', 'waiting_approval', 'uncertain'].includes(run.state)
      ) {
        await this.options.scheduler()?.cancel(run.id);
        const batch = batches.find((b) => b.runId === run.id);
        const uncertain = batch && ['running', 'uncertain', 'result_received', 'blocked'].includes(batch.state);
        await this.automations.transition(
          run.id,
          ['queued', 'preparing', 'starting', 'running', 'waiting_approval', 'uncertain'],
          {
            state: uncertain ? 'uncertain' : 'cancelled',
            reason: uncertain ? '设置已变化，旧执行结果仍待核对' : '邮箱授权或提醒设置已更新',
          },
        );
      }
    for (const batch of batches) {
      if (['running', 'uncertain'].includes(batch.state))
        await this.jobs.change(batch.id, {
          state: 'uncertain',
          error: '设置已变化，本轮已停止接收；请核对原对话后处理，未确认前不会重新整理这些邮件。',
        });
      else if (batch.result && ['result_received', 'blocked'].includes(batch.state))
        await this.jobs.change(batch.id, {
          state: 'blocked',
          error: '设置已变化，已收到的结果未投递；请核对原对话与授权。',
        });
      else if (!['completed', 'cancelled'].includes(batch.state)) await this.jobs.release(batch.id);
    }
  }
  onConversationUnavailable(conversationId: string) {
    return this.mutate(async () => {
      const plans = (await this.accounts.snapshot()).briefings.filter(
        (p) => p.enabled && p.target.conversationId === conversationId,
      );
      for (const plan of plans) {
        await this.accounts.pausePlan(plan.id);
        await this.invalidatePlan(plan.id);
        await this.syncPlan(plan.id);
      }
      if (plans.length) this.changed();
    });
  }
  removeAccount(id: string) {
    return this.mutate(async () => {
      const before = (await this.accounts.snapshot()).briefings.filter((p) => p.accountIds.includes(id));
      this.transport.stop(id);
      await this.invalidateAccount(id);
      await this.accounts.remove(id);
      await this.jobs.purge(id);
      for (const p of before) {
        const current = (await this.accounts.snapshot()).briefings.find((q) => q.id === p.id);
        if (current) await this.syncPlan(current.id);
        else if (p.automationId) {
          const d = (await this.automations.snapshot()).automations.find(
            (d) => d.id === p.automationId && !d.deletedAt,
          );
          if (d) await this.automations.remove(d.id, d.revision);
        }
      }
      this.changed();
      return this.get();
    });
  }
  resyncAccount(id: string) {
    return this.mutate(async () => {
      const account = await this.accounts.account(id);
      await this.invalidateAccount(id);
      for (const p of (await this.accounts.snapshot()).briefings.filter(
        (p) => p.accountIds.includes(id) && p.enabled,
      )) {
        await this.accounts.pausePlan(p.id);
        await this.syncPlan(p.id);
      }
      const base = await this.transport.baseline(await this.access.login(account));
      await this.jobs.baseline(id, base.validity, base.uid);
      await this.accounts.status(id, 'ready');
      this.changed();
      return this.get();
    });
  }
  private async syncPlan(id: string) {
    const plan = (await this.accounts.snapshot()).briefings.find((p) => p.id === id);
    if (!plan) throw Error('MAIL_PLAN_CONFLICT');
    const d = await this.automations.upsertMail(
      {
        name: '邮箱提醒',
        instructions: '按用户授权整理新邮件，沿用伙伴日常语气。',
        target: plan.target,
        schedule: { type: 'daily_times', times: plan.times },
        timezone: plan.timezone,
        catchUp: 'same_day',
        notifications: 'changes_or_failure',
        enabled: plan.enabled,
      },
      { planId: plan.id, revision: plan.revision },
      plan.automationId,
    );
    await this.accounts.setAutomation(plan.id, d.id);
    return d;
  }
  saveBriefing(input: MailBriefingInput) {
    return this.mutate(async () => {
      const q = mailBriefingInputSchema.parse(input);
      const target = (await this.options.targets()).find(
        (t) => t.available && !t.target.roomId && automationTargetKey(t.target) === automationTargetKey(q.target),
      );
      if ((q.enabled && !target) || !this.options.supportsPartner(q.target.partnerId))
        throw Error('MAIL_TARGET_UNAVAILABLE');
      const p = await this.accounts.savePlan(q);
      if (q.id) await this.invalidatePlan(p.id);
      await this.syncPlan(p.id);
      this.changed();
      await this.options.scheduler()?.tick();
      return this.get();
    });
  }
  removeBriefing(id: string) {
    return this.mutate(async () => {
      const p = (await this.accounts.snapshot()).briefings.find((p) => p.id === id);
      if (!p) throw Error('MAIL_PLAN_CONFLICT');
      await this.accounts.removePlan(id);
      await this.invalidatePlan(id);
      if (p.automationId) {
        const d = (await this.automations.snapshot()).automations.find((d) => d.id === p.automationId && !d.deletedAt);
        if (d) await this.automations.remove(d.id, d.revision);
      }
      this.changed();
      return this.get();
    });
  }
  async checkNow(id: string) {
    if (!this.options.backgroundEnabled()) throw Error('MAIL_TARGET_UNAVAILABLE');
    const p = (await this.accounts.snapshot()).briefings.find((p) => p.id === id && p.enabled);
    if (!p?.automationId) throw Error('MAIL_PLAN_CONFLICT');
    await this.automations.queueManual(p.automationId, randomUUID());
    await this.options.scheduler()?.tick();
    this.changed();
    return this.get();
  }
  controlJob(id: string, action: 'retry' | 'cancel' | 'resolve' | 'restore') {
    return this.mutate(async () => {
      const b = await this.jobs.get(id);
      if (!b) throw Error('MAIL_JOB_MISSING');
      const run = (await this.automations.snapshot()).runs.find((r) => r.id === b.runId);
      if (!run) throw Error('MAIL_JOB_MISSING');
      if (action === 'restore') {
        if (
          !this.options.backgroundEnabled() ||
          !b.result ||
          !['blocked', 'result_received'].includes(b.state) ||
          run.state === 'cancelled'
        )
          throw Error('MAIL_JOB_UNCERTAIN');
        await this.briefings.validate(run, { ...b, state: 'result_received' });
        await this.jobs.change(b.id, { state: 'result_received' });
        await this.options.restoreResult(run, b.result);
        await this.jobs.complete(b.id);
        await this.automations.transition(run.id, ['running', 'waiting_approval', 'uncertain', 'failed'], {
          state: 'succeeded',
          summary: b.result,
          messageId: 'automation-result:' + run.id,
          changed: true,
        });
      } else if (action === 'retry') {
        if (!this.options.backgroundEnabled() || b.state !== 'failed' || run.state === 'uncertain')
          throw Error('MAIL_JOB_UNCERTAIN');
        const p = (await this.accounts.snapshot()).briefings.find((p) => p.id === b.planId && p.enabled);
        if (!p?.automationId) throw Error('MAIL_PLAN_CONFLICT');
        await this.jobs.release(b.id);
        if (run.state === 'failed') await this.automations.retry(run.id);
        else await this.automations.queueManual(p.automationId, randomUUID());
      } else {
        await this.options.scheduler()?.cancel(run.id);
        const latest = await this.jobs.get(b.id);
        const unknown = action === 'cancel' && latest && ['running', 'uncertain'].includes(latest.state);
        if (unknown)
          await this.jobs.change(b.id, {
            state: 'uncertain',
            error: '已停止接收，本轮执行结果仍需核对；不会自动重新整理。',
          });
        else await this.jobs.release(b.id);
        await this.automations.transition(
          run.id,
          ['queued', 'preparing', 'starting', 'running', 'waiting_approval', 'uncertain', 'failed'],
          {
            state: unknown ? 'uncertain' : 'cancelled',
            reason: unknown
              ? '停止后结果待确认'
              : action === 'resolve'
                ? '用户已核对结果，本批次结束；邮件保留待处理。'
                : 'user_cancelled',
          },
        );
      }
      await this.options.scheduler()?.tick();
      this.changed();
      return this.get();
    });
  }
  deliver(run: AutomationRun, summary: string, completed: boolean, publish: () => Promise<void>) {
    return this.mutate(async () => {
      const current = (await this.automations.snapshot()).runs.find((r) => r.id === run.id);
      if (!current || !['running', 'waiting_approval'].includes(current.state)) throw Error('MAIL_REVISION_CHANGED');
      await this.briefings.beforeSave(run, summary, completed);
      await publish();
      await this.briefings.saved(run);
    });
  }
  async dispose() {
    this.closed = true;
    this.transport.stop();
    await this.mutation;
    await this.jobs.dispose();
    this.listeners.clear();
  }
}
