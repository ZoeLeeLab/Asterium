// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { QQActivityDelivery } from '../../src/main/qq/QQActivityDelivery';
import { qqTarget } from '../helpers/qqFixture';
import type { QQActivity } from '../../src/shared/qq';
afterEach(() => vi.useRealTimers());
it('coalesces high-frequency QQ text while flushing approval and terminal events immediately and in order', () => {
  vi.useFakeTimers();
  const publish = vi.fn(),
    delivery = new QQActivityDelivery(publish);
  const activity = (sequence: number, data: object = {}): QQActivity => ({
    jobId: 'synthetic-qq',
    target: qqTarget,
    source: {
      messageId: 'synthetic-qq-user',
      authorId: 'synthetic-user',
      authorType: 'user',
      content: '合成',
      createdAt: '09:00',
    },
    event: {
      protocolVersion: 2,
      type: 'text.delta',
      eventId: 'synthetic-' + sequence,
      sequence,
      runId: 'synthetic-run',
      sessionId: qqTarget.nativeThreadId,
      partnerId: qqTarget.partnerId,
      conversationId: qqTarget.conversationId,
      clientMessageId: 'qq:synthetic-qq',
      connectionSource: 'api_partner',
      occurredAt: new Date().toISOString(),
      text: '字',
      ...data,
    } as QQActivity['event'],
  });
  for (let i = 1; i <= 5000; i++) delivery.send(activity(i));
  expect(publish).not.toHaveBeenCalled();
  delivery.send(
    activity(5001, {
      type: 'authorization.requested',
      authorizationId: 'synthetic-auth',
    }),
  );
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls[0][0].event.text).toHaveLength(5000);
  expect(publish.mock.calls[1][0].event.type).toBe('authorization.requested');
  delivery.send(activity(5002));
  vi.advanceTimersByTime(50);
  expect(publish).toHaveBeenCalledTimes(3);
  delivery.send(activity(5003));
  delivery.send(activity(5004, { type: 'run.completed' }));
  expect(publish.mock.calls.slice(-2).map((c) => c[0].event.type)).toEqual([
    'text.delta',
    'run.completed',
  ]);
  delivery.dispose();
  delivery.send(activity(5005));
  vi.runOnlyPendingTimers();
  expect(publish).toHaveBeenCalledTimes(5);
});
