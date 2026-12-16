import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  automationTargetKey,
  type AutomationTargetOption,
} from '../../shared/automations';
import {
  QQ_JOB_STATES,
  qqAccountActionSchema,
  qqInputSchema,
  qqJobActionSchema,
  type QQAccountAction,
  type QQInput,
  type QQJobAction,
  type QQStatus,
  type QQView,
} from '../../shared/qq';
import type { QQAccountStore, StoredQQAccount } from './QQAccountStore';
import type { QQJob, QQJobStore } from './QQJobStore';
import type { QQExecutionPort } from './QQRuntimeBridge';
import type { QQConnection, QQInbound, QQTransport } from './QQTransport';
import { qqError } from './qqErrors';

interface Options {
  targets(): Promise<AutomationTargetOption[]>;
  available(target: QQJob['target']): Promise<'ready' | 'busy' | 'unavailable'>;
  backgroundEnabled(): boolean;
  execution(): QQExecutionPort;
}
interface Live {
  controller: AbortController;
  connection?: QQConnection;
}
export class QQService {
  private readonly live = new Map<string, Live>();
  private readonly statuses: Record<string, QQStatus> = {};
  private readonly running = new Map<
    string,
    { controller: AbortController; botId: string; conversationId: string }
  >();
  private readonly pairs = new Map<
    string,
    { digest: Buffer; expires: number; attempts: number }
  >();
  private readonly statusNotices = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private mutation = Promise.resolve();
  private timer?: ReturnType<typeof setInterval>;
  private notice?: ReturnType<typeof setTimeout>;
  private ticking = false;
  private closed = false;
  constructor(
    readonly accounts: QQAccountStore,
    readonly jobs: QQJobStore,
    private readonly transport: QQTransport,
    private readonly options: Options,
  ) {}
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private changed() {
    if (this.closed || this.notice) return;
    this.notice = setTimeout(() => {
      this.notice = undefined;
      if (!this.closed) for (const listener of this.listeners) listener();
    }, 100);
    this.notice.unref?.();
  }
  private mutate<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(fn, fn);
    this.mutation = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  async initialize(deletedConversations: string[] = []) {
    const accounts = await this.accounts.list();
    if (!this.options.backgroundEnabled() || !accounts.length || this.closed)
      return;
    await this.jobs.recover();
    if (deletedConversations.length)
      await this.jobs.scrubConversations(deletedConversations);
    for (const a of accounts.filter((a) => a.enabled)) await this.start(a);
    if (!this.timer) {
      this.timer = setInterval(() => {
        void this.tick().catch(() => this.changed());
      }, 2000);
      this.timer.unref?.();
    }
    await this.tick();
  }
  async get(): Promise<QQView> {
    const accounts = await this.accounts.list();
    return {
      accounts: accounts.map((a) => this.accounts.public(a)),
      targets: (await this.options.targets()).filter(
        (t) => !t.target.roomId && t.target.sourceMode !== 'existing_thread',
      ),
      statuses: Object.fromEntries(
        accounts.map((a) => [
          a.id,
          this.statuses[a.id] ?? {
            state: a.enabled ? 'disconnected' : 'paused',
          },
        ]),
      ),
      jobs: accounts.length
        ? (await this.jobs.list()).map((j) => ({
            id: j.id,
            botId: j.botId,
            state: j.state,
            createdAt: j.createdAt,
            error: j.error,
            canSend: Boolean(
              j.result &&
              [
                'failed',
                'uncertain',
                'result_received',
                'result_saved',
              ].includes(j.state),
            ),
          }))
        : [],
      backgroundEnabled: this.options.backgroundEnabled(),
    };
  }
  onConversationUnavailable(conversationId: string) {
    return this.mutate(async () => {
      if (!(await this.accounts.list()).length) return;
      for (const r of this.running.values())
        if (r.conversationId === conversationId) r.controller.abort();
      await this.jobs.scrubConversations([conversationId]);
      this.changed();
    });
  }
  private async validTarget(target: QQJob['target']) {
    const available = (await this.options.targets()).some(
      (t) =>
        t.available &&
        automationTargetKey(t.target) === automationTargetKey(target) &&
        t.target.bindingGeneration === target.bindingGeneration &&
        t.target.workspaceSignature === target.workspaceSignature,
    );
    if (!available) throw Error('QQ_TARGET_UNAVAILABLE');
  }
  save(input: QQInput) {
    return this.mutate(async () => {
      const q = qqInputSchema.parse(input);
      if (q.enabled) await this.validTarget(q.target);
      const a = await this.accounts.save(q);
      await this.invalidate(a.id);
      await this.stop(a.id);
      if (a.enabled && this.options.backgroundEnabled()) await this.start(a);
      this.changed();
      return this.get();
    });
  }
  action(input: QQAccountAction) {
    return this.mutate(async () => {
      const q = qqAccountActionSchema.parse(input),
        a = await this.accounts.get(q.id);
      if (!a || a.revision !== q.revision) throw Error('QQ_CONFLICT');
      if (q.action === 'reconnect') {
        if (!a.enabled) throw Error('QQ_PAIR_UNAVAILABLE');
        await this.validTarget(a.target);
        await this.stop(a.id);
        if (this.options.backgroundEnabled()) await this.start(a);
      } else {
        if (q.action === 'enable') await this.validTarget(a.target);
        await this.invalidate(a.id);
        await this.stop(a.id);
        if (q.action === 'remove') {
          await this.accounts.remove(a.id, a.revision);
          await this.jobs.purge(a.id);
          delete this.statuses[a.id];
        } else {
          const next = await this.accounts.change(
            a.id,
            a.revision,
            q.action === 'unpair'
              ? { owner: null }
              : { enabled: q.action === 'enable' },
          );
          if (next.enabled && this.options.backgroundEnabled())
            await this.start(next);
        }
      }
      this.changed();
      return this.get();
    });
  }
  pair(id: string) {
    return this.mutate(async () => {
      const a = await this.accounts.get(id);
      if (
        !a?.enabled ||
        !this.options.backgroundEnabled() ||
        !this.live.has(id)
      )
        throw Error('QQ_PAIR_UNAVAILABLE');
      const code = 'AST-' + randomBytes(6).toString('hex').toUpperCase(),
        expires = Date.now() + 10 * 60_000;
      this.pairs.set(id, {
        digest: createHash('sha256').update(code).digest(),
        expires,
        attempts: 0,
      });
      return { code, expiresAt: new Date(expires).toISOString() };
    });
  }
  private async start(a: StoredQQAccount) {
    if (this.closed || !a.enabled || !this.options.backgroundEnabled()) return;
    const live: Live = { controller: new AbortController() };
    this.live.set(a.id, live);
    this.statuses[a.id] = {
      ...this.statuses[a.id],
      state: 'connecting',
      error: undefined,
    };
    this.changed();
    try {
      const secret = await this.accounts.secret(a);
      if (!secret) throw Error('QQ_SECRET_REQUIRED');
      live.connection = await this.transport.connect({
        id: a.id,
        appId: a.appId,
        secret,
        signal: live.controller.signal,
        receive: (m) => this.receive(a.id, live, m),
        status: (state) => {
          if (this.live.get(a.id) !== live || live.controller.signal.aborted)
            return;
          this.statuses[a.id] = {
            ...this.statuses[a.id],
            state,
            error: state === 'error' ? qqError(undefined) : undefined,
          };
          this.changed();
          if (state === 'connected') void this.tick().catch(() => undefined);
        },
      });
      if (live.controller.signal.aborted) await live.connection.stop();
    } catch {
      if (!live.controller.signal.aborted) {
        this.statuses[a.id] = { state: 'error', error: qqError(undefined) };
        this.changed();
      }
    }
    if (!this.timer && !this.closed) {
      this.timer = setInterval(() => {
        void this.tick().catch(() => this.changed());
      }, 2000);
      this.timer.unref?.();
    }
  }
  private async stop(id: string) {
    const live = this.live.get(id);
    this.live.delete(id);
    this.pairs.delete(id);
    live?.controller.abort();
    await live?.connection?.stop();
    this.statuses[id] = {
      ...this.statuses[id],
      state: 'paused',
      error: undefined,
    };
  }
  private async invalidate(id: string) {
    for (const r of this.running.values())
      if (r.botId === id) r.controller.abort();
    await this.jobs.invalidate(id);
  }
  private receive(id: string, live: Live, raw: QQInbound) {
    return this.mutate(async () => {
      if (
        this.closed ||
        this.live.get(id) !== live ||
        live.controller.signal.aborted ||
        !this.options.backgroundEnabled()
      )
        return;
      const a = await this.accounts.get(id);
      if (
        !a?.enabled ||
        raw.kind !== 'c2c' ||
        typeof raw.senderId !== 'string' ||
        !raw.senderId ||
        raw.senderId.length > 256 ||
        typeof raw.messageId !== 'string' ||
        !raw.messageId ||
        raw.messageId.length > 256
      )
        return;
      if (typeof raw.content !== 'string' || raw.content.length > 16_000)
        return;
      const text = raw.content.trim();
      const challenge = this.pairs.get(id);
      if (/^\/绑定(?:\s|$)/.test(text)) {
        if (!challenge) return;
        if (++challenge.attempts > 8 || challenge.expires < Date.now()) {
          this.pairs.delete(id);
          return;
        }
        const supplied = createHash('sha256')
          .update(text.replace(/^\/绑定\s+/, '').trim())
          .digest();
        if (!timingSafeEqual(challenge.digest, supplied)) return;
        this.pairs.delete(id);
        await this.invalidate(id);
        await this.accounts.change(id, a.revision, { owner: raw.senderId });
        await live.connection
          ?.send(
            { targetId: raw.senderId, msgId: raw.messageId, part: 1 },
            '已绑定，可以在这里继续和星丛伙伴聊天。',
            live.controller.signal,
          )
          .catch(() => undefined);
        this.changed();
        return;
      }
      if (!a.owner || a.owner !== raw.senderId) return;
      this.statuses[id] = {
        ...this.statuses[id],
        state: this.statuses[id]?.state ?? 'connected',
        receivedAt: new Date().toISOString(),
      };
      this.changed();
      if (raw.hasAttachments || !text) {
        await live.connection
          ?.send(
            { targetId: raw.senderId, msgId: raw.messageId, part: 1 },
            '当前 QQ 连接先支持文字，附件请在星丛里发送。',
            live.controller.signal,
          )
          .catch(() => undefined);
        return;
      }
      await this.validTarget(a.target);
      const jobId = createHash('sha256')
        .update(id + '\0' + raw.messageId)
        .digest('hex');
      await this.jobs.add({
        id: jobId,
        botId: id,
        revision: a.revision,
        target: a.target,
        senderId: raw.senderId,
        messageId: raw.messageId,
        text,
        createdAt: new Date().toISOString(),
        state: 'queued',
        sentParts: 0,
      });
      this.changed();
      queueMicrotask(() => {
        void this.tick().catch(() => undefined);
      });
    });
  }
  async validate(job: QQJob) {
    if (this.closed || !this.options.backgroundEnabled())
      throw Error('QQ_ACCESS_DENIED');
    const a = await this.accounts.get(job.botId),
      current = await this.jobs.get(job.id);
    if (
      !a?.enabled ||
      a.revision !== job.revision ||
      a.owner !== job.senderId ||
      !current ||
      current.state === 'cancelled' ||
      automationTargetKey(a.target) !== automationTargetKey(job.target)
    )
      throw Error('QQ_ACCESS_DENIED');
    await this.validTarget(job.target);
    if ((await this.options.available(job.target)) === 'unavailable')
      throw Error('QQ_TARGET_UNAVAILABLE');
  }
  async state(job: QQJob, state: 'running' | 'waiting_approval') {
    await this.validate(job);
    await this.jobs.change(
      job.id,
      ['starting', 'running', 'waiting_approval'],
      { state },
    );
    this.changed();
    if (state === 'waiting_approval')
      this.notify(
        job,
        'waiting',
        '这一步需要你确认，请回星丛的原对话处理审批或提问。',
      );
  }
  private notify(job: QQJob, kind: 'waiting' | 'failed', text: string) {
    const key = job.id + ':' + kind;
    if (this.statusNotices.has(key)) return;
    this.statusNotices.add(key);
    while (this.statusNotices.size > 200)
      this.statusNotices.delete(this.statusNotices.values().next().value!);
    void (async () => {
      await this.validate(job);
      const current = await this.jobs.get(job.id),
        live = this.live.get(job.botId);
      if (
        !current ||
        !live?.connection ||
        current.state === 'delivered' ||
        (kind === 'waiting' && current.state !== 'waiting_approval')
      )
        return;
      // Statuses have their own stable sequence numbers; final text starts at 10.
      await live.connection.send(
        {
          targetId: job.senderId,
          msgId: job.messageId,
          part: kind === 'waiting' ? 1 : 2,
        },
        text,
        live.controller.signal,
      );
    })().catch(() => undefined); // A platform notice failure must not restart a model run.
  }
  async tick() {
    if (
      this.closed ||
      this.ticking ||
      !this.options.backgroundEnabled() ||
      !(await this.accounts.list()).length
    )
      return;
    this.ticking = true;
    try {
      for (const job of await this.jobs.ready()) {
        if (
          this.running.has(job.id) ||
          [...this.running.values()].some(
            (r) => r.conversationId === job.target.conversationId,
          )
        )
          continue;
        const live = this.live.get(job.botId);
        if (
          !live?.connection ||
          this.statuses[job.botId]?.state !== 'connected'
        )
          continue;
        try {
          await this.validate(job);
          if (
            job.state === 'queued' &&
            (await this.options.available(job.target)) !== 'ready'
          )
            continue;
        } catch {
          await this.jobs.change(job.id, [job.state], {
            state: 'failed',
            error: qqError(Error('QQ_TARGET_UNAVAILABLE')),
          });
          this.changed();
          continue;
        }
        const controller = new AbortController();
        this.running.set(job.id, {
          botId: job.botId,
          conversationId: job.target.conversationId,
          controller,
        });
        void this.process(job, live, controller.signal)
          .finally(() => {
            this.running.delete(job.id);
            this.changed();
          })
          .catch(() => undefined);
      }
    } finally {
      this.ticking = false;
    }
  }
  private async process(job: QQJob, live: Live, signal: AbortSignal) {
    try {
      if (job.state === 'queued') {
        if (
          !(await this.jobs.change(job.id, ['queued'], { state: 'starting' }))
        )
          return;
        this.changed();
        const result = await this.options.execution().launch(job, signal);
        if (result.state !== 'completed') {
          await this.jobs.change(
            job.id,
            ['starting', 'running', 'waiting_approval'],
            {
              state:
                result.state === 'uncertain'
                  ? 'uncertain'
                  : result.state === 'cancelled'
                    ? 'cancelled'
                    : 'failed',
              error:
                result.state === 'uncertain'
                  ? '执行结果待确认，请查看星丛原对话。'
                  : '本轮未完成，请查看星丛原对话。',
            },
          );
          if (!signal.aborted)
            this.notify(
              job,
              'failed',
              '这一轮没有完成，请回星丛原对话查看；不会自动重复执行。',
            );
          return;
        }
        if (!result.text.trim() || !result.runId)
          throw Error('QQ_EMPTY_RESULT');
        await this.mutate(async () => {
          await this.validate(job);
          signal.throwIfAborted();
          const received = await this.jobs.change(
            job.id,
            ['starting', 'running', 'waiting_approval'],
            {
              state: 'result_received',
              result: result.text,
              runId: result.runId,
            },
          );
          if (!received) throw Error('QQ_ACCESS_DENIED');
          job = received;
        });
      }
      if (job.state === 'result_received') {
        await this.mutate(async () => {
          await this.validate(job);
          signal.throwIfAborted();
          await this.options.execution().publish(job);
          const saved = await this.jobs.change(job.id, ['result_received'], {
            state: 'result_saved',
          });
          if (!saved) throw Error('QQ_ACCESS_DENIED');
          job = saved;
        });
      }
      if (job.state !== 'result_saved' || !job.result) return;
      if (job.result.length > 16_000) throw Error('QQ_MESSAGE_TOO_LARGE');
      const parts = job.result.match(/[\s\S]{1,1800}/gu) ?? [];
      if (
        !(await this.jobs.change(job.id, ['result_saved'], {
          state: 'sending',
        }))
      )
        return;
      this.changed();
      for (let i = job.sentParts; i < parts.length; i++) {
        await this.validate(job);
        signal.throwIfAborted();
        if (this.live.get(job.botId) !== live || !live.connection)
          throw Error('QQ_JOB_UNCERTAIN');
        await live.connection.send(
          { targetId: job.senderId, msgId: job.messageId, part: i + 10 },
          parts[i],
          signal,
        );
        await this.jobs.change(job.id, ['sending'], { sentParts: i + 1 });
      }
      await this.jobs.change(job.id, ['sending'], {
        state: 'delivered',
        error: undefined,
      });
      this.statuses[job.botId] = {
        ...this.statuses[job.botId],
        state: 'connected',
        sentAt: new Date().toISOString(),
      };
    } catch (e) {
      const current = await this.jobs.get(job.id);
      if (
        current &&
        current.state !== 'cancelled' &&
        current.state !== 'delivered'
      )
        await this.jobs.change(job.id, [current.state], {
          state:
            current.state === 'sending' ||
            ['starting', 'running', 'waiting_approval'].includes(current.state)
              ? 'uncertain'
              : 'failed',
          error: qqError(e),
        });
      if (!signal.aborted)
        this.notify(
          job,
          'failed',
          '这一轮没有完成，请回星丛原对话查看；不会自动重复执行。',
        );
    } finally {
      this.changed();
    }
  }
  jobAction(input: QQJobAction) {
    return this.mutate(async () => {
      const q = qqJobActionSchema.parse(input),
        job = await this.jobs.get(q.id);
      if (!job) throw Error('QQ_JOB_UNCERTAIN');
      if (q.action === 'send_result') {
        await this.validate(job);
        if (
          !job.result ||
          !job.runId ||
          !['failed', 'uncertain', 'result_received', 'result_saved'].includes(
            job.state,
          ) ||
          this.running.has(job.id)
        )
          throw Error('QQ_JOB_UNCERTAIN');
        await this.jobs.change(job.id, [job.state], {
          state: 'result_received',
          error: undefined,
        });
      } else {
        if (
          q.action === 'cancel' &&
          ['delivered', 'cancelled'].includes(job.state)
        )
          return this.get();
        if (q.action === 'resolve' && job.state !== 'uncertain')
          throw Error('QQ_JOB_UNCERTAIN');
        this.running.get(job.id)?.controller.abort();
        const uncertain =
          q.action === 'cancel' &&
          ['starting', 'running', 'waiting_approval', 'sending'].includes(
            job.state,
          );
        await this.jobs.change(job.id, QQ_JOB_STATES, {
          state: uncertain ? 'uncertain' : 'cancelled',
          error: uncertain ? '本轮已停止接收，远端执行结果待确认。' : undefined,
        });
      }
      this.changed();
      return this.get();
    });
  }
  async dispose() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    if (this.notice) clearTimeout(this.notice);
    for (const r of this.running.values()) r.controller.abort();
    for (const id of [...this.live.keys()]) await this.stop(id);
    await this.mutation;
    // Active model requests are marked uncertain on the next isolated startup.
    await this.jobs.dispose();
    this.listeners.clear();
    this.pairs.clear();
  }
}
