// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { QQRuntimeBridge } from '../../src/main/qq/QQRuntimeBridge';
import { SingleChatMessageStore } from '../../src/main/conversation/SingleChatMessageStore';
import type { QQJob } from '../../src/main/qq/QQJobStore';
import {
  AGENT_PROTOCOL_VERSION,
  type PartnerEvent,
  type SendMessageCommand,
} from '../../src/shared/agentProtocol';
import { qqFixture, qqTarget } from '../helpers/qqFixture';

const fixtures: Awaited<ReturnType<typeof qqFixture>>[] = [];
afterEach(async () => {
  for (const f of fixtures.splice(0)) await f.close();
});
async function fixture() {
  const f = await qqFixture();
  fixtures.push(f);
  const messages = new SingleChatMessageStore(f.root + '/messages.json');
  await messages.sync([
    {
      conversationId: qqTarget.conversationId,
      partnerId: qqTarget.partnerId,
      sessionId: qqTarget.nativeThreadId,
      permissionMode: 'read_only',
      messages: [
        {
          messageId: 'old',
          authorId: qqTarget.partnerId,
          authorType: 'partner',
          content: '之前的上下文',
          createdAt: '00:00',
        },
      ],
    },
  ]);
  const job: QQJob = {
    id: 'synthetic-job',
    botId: 'synthetic-bot',
    revision: 1,
    target: qqTarget,
    senderId: 'synthetic-owner',
    messageId: 'synthetic-msg',
    text: '继续聊',
    createdAt: new Date().toISOString(),
    state: 'queued',
    sentParts: 0,
  };
  const validate = vi.fn(async () => undefined),
    state = vi.fn<ConstructorParameters<typeof QQRuntimeBridge>[0]['state']>(
      async () => undefined,
    ),
    activity = vi.fn(),
    cancel = vi.fn(async () => undefined);
  const o: ConstructorParameters<typeof QQRuntimeBridge>[0] = {
    messages,
    validate,
    state,
    activity,
    catalog: {
      partner: () => ({
        partnerId: qqTarget.partnerId,
        runtime: { kind: 'api', connection: { provider: 'custom' } },
        runtimeContext: {},
        publicIdentity: { displayName: '合成伙伴' },
      }),
      user: () => ({ displayName: '合成用户' }),
    } as any,
    coordinator: { cancel } as any,
    startApi: vi.fn(),
    startLocal: vi.fn(),
  };
  const runtime = new QQRuntimeBridge(o);
  let command!: SendMessageCommand,
    sequence = 0;
  (o.startApi as ReturnType<typeof vi.fn>).mockImplementation(
    async (r: { command: SendMessageCommand }) => {
      command = r.command;
      await runtime.observe(event({ type: 'session.bound' }), command);
      return { runId: 'synthetic-run', sessionId: qqTarget.nativeThreadId };
    },
  );
  function event(value: Record<string, unknown>): PartnerEvent {
    return {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      partnerId: qqTarget.partnerId,
      conversationId: qqTarget.conversationId,
      connectionSource: qqTarget.sourceMode,
      sessionId: qqTarget.nativeThreadId,
      runId: 'synthetic-run',
      clientMessageId: 'qq:' + job.id,
      occurredAt: new Date().toISOString(),
      eventId: 'synthetic-' + ++sequence,
      sequence,
      ...value,
    } as PartnerEvent;
  }
  return {
    ...f,
    messages,
    job,
    o,
    runtime,
    event,
    activity,
    validate,
    state,
    cancel,
    command: () => command,
  };
}
it('uses the ordinary runtime with native permissions, original context and a canonical reply, without background tool restrictions', async () => {
  const f = await fixture(),
    promise = f.runtime.launch(f.job, new AbortController().signal);
  await vi.waitFor(() => expect(f.o.startApi).toHaveBeenCalledTimes(1));
  expect((f.o.startApi as any).mock.calls[0][0]).not.toHaveProperty(
    'background',
  );
  expect(f.command()).toMatchObject({
    sessionId: qqTarget.nativeThreadId,
    execution: { permissionMode: 'read_only' },
    apiContext: { history: [{ role: 'assistant', content: '之前的上下文' }] },
  });
  await f.runtime.validate(f.command());
  f.runtime.incoming(
    f.event({
      type: 'authorization.requested',
      authorizationId: 'synthetic-auth',
      toolCallId: 'synthetic-tool',
    }),
  );
  f.runtime.incoming(
    f.event({
      type: 'authorization.resolved',
      authorizationId: 'synthetic-auth',
    }),
  );
  f.runtime.incoming(f.event({ type: 'text.delta', text: '合成回复' }));
  f.runtime.incoming(f.event({ type: 'run.completed' }));
  const result = await promise;
  expect(result).toEqual({
    state: 'completed',
    text: '合成回复',
    runId: 'synthetic-run',
  });
  expect(f.state.mock.calls.map((c) => c[1])).toEqual([
    'waiting_approval',
    'running',
  ]);
  await f.runtime.publish({
    ...f.job,
    result: result.text,
    runId: result.runId,
  });
  expect(
    (await f.messages.getConversation(qqTarget.conversationId))?.messages.at(
      -1,
    ),
  ).toMatchObject({
    messageId: 'assistant-synthetic-run',
    content: '合成回复',
    channelJobId: 'synthetic-job',
  });
});
it('refuses mismatched sessions and revoked replies; cancellation never starts a replacement run', async () => {
  const f = await fixture(),
    controller = new AbortController(),
    promise = f.runtime.launch(f.job, controller.signal);
  await vi.waitFor(() => expect(f.o.startApi).toHaveBeenCalledTimes(1));
  await expect(
    f.runtime.observe(
      f.event({
        type: 'text.delta',
        text: '越界',
        sessionId: 'another-thread',
      }),
      f.command(),
    ),
  ).rejects.toThrow('QQ_ACCESS_DENIED');
  controller.abort();
  expect((await promise).state).toBe('uncertain');
  expect(f.cancel).toHaveBeenCalledTimes(1);
  f.runtime.incoming(f.event({ type: 'run.completed' }));
  expect(f.o.startApi).toHaveBeenCalledTimes(1);
  f.validate.mockRejectedValueOnce(Error('QQ_ACCESS_DENIED'));
  await expect(
    f.runtime.publish({ ...f.job, result: '迟到', runId: 'synthetic-run' }),
  ).rejects.toThrow('QQ_ACCESS_DENIED');
  expect(
    (await f.messages.getConversation(qqTarget.conversationId))?.messages,
  ).toHaveLength(1);
});

it('settles a native stream that ends without a terminal event instead of leaving the QQ queue blocked', async () => {
  const f = await fixture(),
    result = f.runtime.launch(f.job, new AbortController().signal);
  await vi.waitFor(() => expect(f.o.startApi).toHaveBeenCalledTimes(1));
  f.runtime.incoming(f.event({ type: 'text.delta', text: '合成部分回复' }));
  await f.runtime.released(f.command());
  expect(await result).toMatchObject({
    state: 'uncertain',
    text: '合成部分回复',
  });
  expect(f.o.startApi).toHaveBeenCalledTimes(1);
  expect(f.cancel).toHaveBeenCalledTimes(1);
});

it('revalidates queued permissions and API history under the original conversation lease', async () => {
  const f = await fixture(),
    controller = new AbortController(),
    pending = f.runtime.launch(f.job, controller.signal);
  await vi.waitFor(() => expect(f.o.startApi).toHaveBeenCalledTimes(1));
  const source = (await f.messages.getConversation(qqTarget.conversationId))!;
  await f.messages.sync([
    {
      ...source,
      permissionMode: 'manual',
      messages: [
        ...source.messages,
        {
          messageId: 'synthetic-latest',
          authorId: qqTarget.partnerId,
          authorType: 'partner',
          content: '排队期间更新的上下文',
          createdAt: '09:01',
        },
      ],
    },
  ]);
  await f.runtime.validate(f.command());
  expect(f.command().execution?.permissionMode).toBe('manual');
  expect(f.command().apiContext?.history.at(-1)?.content).toBe(
    '排队期间更新的上下文',
  );
  controller.abort();
  await pending;
});

it('continues a local native thread without loading or injecting the full chat transcript', async () => {
  const f = await fixture(),
    controller = new AbortController();
  const job = {
    ...f.job,
    target: { ...qqTarget, sourceMode: 'local_cli' as const },
  };
  (f.o.catalog as any).partner = () => ({
    partnerId: qqTarget.partnerId,
    publicIdentity: { displayName: '合成本地伙伴' },
    runtimeContext: {},
    runtime: { kind: 'local', adapterType: 'codex_cli', workspaceGrantIds: [] },
  });
  vi.spyOn(f.messages, 'getConversation').mockRejectedValue(
    Error('FULL_TRANSCRIPT_MUST_NOT_LOAD'),
  );
  let command!: SendMessageCommand;
  (f.o.startLocal as any).mockImplementation(
    async (r: { command: SendMessageCommand }) => {
      command = r.command;
      await f.runtime.observe(
        f.event({ type: 'session.bound', connectionSource: 'local_cli' }),
        command,
      );
      return { runId: 'synthetic-run', sessionId: qqTarget.nativeThreadId };
    },
  );
  const result = f.runtime.launch(job, controller.signal);
  await vi.waitFor(() => expect(f.o.startLocal).toHaveBeenCalledTimes(1));
  await f.runtime.validate(command);
  expect(command.apiContext).toBeUndefined();
  expect(f.messages.getConversation).not.toHaveBeenCalled();
  expect(f.o.startApi).not.toHaveBeenCalled();
  controller.abort();
  await result;
});
