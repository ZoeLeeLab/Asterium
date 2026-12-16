// @vitest-environment node
import { expect, it, vi } from 'vitest';
const sdk = vi.hoisted(() => ({ instances: [] as any[] }));
vi.mock('@tencent-connect/qqbot-nodejs', () => ({
  QQBot: class {
    listeners: Record<string, (...args: any[]) => any> = {};
    send = vi.fn(async () => ({}));
    stopped = false;
    finish?: () => void;
    constructor(readonly options: any) {
      sdk.instances.push(this);
    }
    on(name: string, listener: (...args: any[]) => any) {
      this.listeners[name] = listener;
    }
    start(signal: AbortSignal) {
      return new Promise<void>((resolve) => {
        this.finish = resolve;
        signal.addEventListener('abort', resolve as any, { once: true });
      });
    }
    stop() {
      this.stopped = true;
      this.finish?.();
    }
  },
}));
import { QQSdkTransport } from '../../src/main/qq/QQSdkTransport';
it('uses only the official protocol SDK; limits inbound messages to C2C and replies with stable passive anchors', async () => {
  const receive = vi.fn(async () => undefined),
    status = vi.fn(),
    controller = new AbortController();
  const c = await new QQSdkTransport().connect({
    id: 'synthetic',
    appId: '111111111',
    secret: 'synthetic-secret',
    signal: controller.signal,
    receive,
    status,
  });
  const bot = sdk.instances.at(-1);
  expect(bot.options).toMatchObject({
    appId: '111111111',
    markdownSupport: false,
  });
  expect(bot.options).not.toHaveProperty('logger');
  await bot.listeners.message({}, { kind: 'group', content: '不接群聊' });
  expect(receive).not.toHaveBeenCalled();
  await bot.listeners.message(
    {},
    {
      kind: 'c2c',
      senderId: 'synthetic-owner',
      messageId: 'synthetic-msg',
      content: '合成文字',
      timestamp: '2026-01-01',
      attachments: [],
    },
  );
  expect(receive).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'c2c',
      senderId: 'synthetic-owner',
      messageId: 'synthetic-msg',
      hasAttachments: false,
    }),
  );
  await c.send(
    { targetId: 'synthetic-owner', msgId: 'synthetic-msg', part: 10 },
    '合成回复',
    controller.signal,
  );
  expect(bot.send).toHaveBeenCalledWith({
    target: {
      scope: 'c2c',
      targetId: 'synthetic-owner',
      msgId: 'synthetic-msg',
    },
    content: '合成回复',
    msgType: 0,
    extra: { msg_seq: 10 },
  });
  bot.listeners.ready();
  bot.listeners.resumed();
  bot.listeners.error(Error('synthetic-token'));
  expect(status).toHaveBeenLastCalledWith('error');
  expect(JSON.stringify(status.mock.calls)).not.toContain('synthetic-token');
  controller.abort();
  await expect(
    c.send(
      { targetId: 'x', msgId: 'y', part: 10 },
      '禁止发送',
      controller.signal,
    ),
  ).rejects.toThrow();
  await c.stop();
  expect(bot.stopped).toBe(true);
});
it('stops consumption on a durable-admission failure instead of logging raw provider or storage errors', async () => {
  const controller = new AbortController(),
    status = vi.fn();
  const c = await new QQSdkTransport().connect({
    id: 'synthetic',
    appId: '111111111',
    secret: 'synthetic-secret',
    signal: controller.signal,
    receive: async () => {
      throw Error('synthetic-private-content');
    },
    status,
  });
  const bot = sdk.instances.at(-1);
  await bot.listeners.message(
    {},
    {
      kind: 'c2c',
      senderId: 'synthetic-owner',
      messageId: 'synthetic-msg',
      content: '合成',
      attachments: [],
    },
  );
  expect(bot.stopped).toBe(true);
  expect(JSON.stringify(status.mock.calls)).not.toContain(
    'synthetic-private-content',
  );
  await c.stop();
});
