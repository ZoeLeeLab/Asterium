import type { QQConnection, QQTransport } from './QQTransport';

/** Protocol-only QQ SDK. No model, persona, filesystem or command execution. */
export class QQSdkTransport implements QQTransport {
  async connect(
    input: Parameters<QQTransport['connect']>[0],
  ): Promise<QQConnection> {
    const { QQBot } = await import('@tencent-connect/qqbot-nodejs');
    input.signal.throwIfAborted();
    const bot = new QQBot({
      appId: input.appId,
      appSecret: input.secret,
      accountId: input.id,
      // Gateway retry can resume during this process; durable work belongs to QQJobStore.
      markdownSupport: false,
      reconnect: { maxAttempts: Infinity },
    });
    bot.on('ready', () => input.status('connected'));
    bot.on('resumed', () => input.status('connected'));
    bot.on('disconnected', () => input.status('disconnected'));
    bot.on('error', () => input.status('error'));
    bot.on('message', async (_ctx, msg) => {
      if (msg.kind !== 'c2c') return;
      try {
        await input.receive({
          messageId: msg.messageId,
          senderId: msg.senderId,
          kind: msg.kind,
          content: msg.content,
          timestamp: msg.timestamp,
          hasAttachments: Boolean(msg.attachments?.length),
        });
      } catch {
        // Stop on admission failure. The gateway may already have advanced its
        // in-memory sequence; this is not a guarantee of offline replay.
        input.status('error');
        bot.stop();
      }
    });
    input.status('connecting');
    const running = bot.start(input.signal).catch(() => {
      if (!input.signal.aborted) input.status('error');
    });
    return {
      async send(target, text, signal) {
        signal.throwIfAborted();
        // Stable per-inbound part number; retries never synthesize a new model call.
        await bot.send({
          target: {
            scope: 'c2c',
            targetId: target.targetId,
            msgId: target.msgId,
          },
          content: text,
          msgType: 0,
          extra: { msg_seq: target.part },
        });
        signal.throwIfAborted();
      },
      async stop() {
        bot.stop();
        await running;
      },
    };
  }
}
