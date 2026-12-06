import { expect, it } from 'vitest';
import { prototypeReducer } from '../../src/renderer/app/PrototypeProvider';
import { createTestState } from '../fixtures/applicationState';
import { ASTERIUM_USER_ID } from '../../src/shared/identity';
import { AGENT_PROTOCOL_VERSION, type AdapterEventBase, type PartnerEvent } from '../../src/shared/agentProtocol';

type Payload<T> = T extends PartnerEvent ? Omit<T, keyof AdapterEventBase> : never;

function setup() {
  const state = createTestState(), partnerId = state.partners[0].id;
  state.conversations = [{ id: 'fixture-chat', partnerId, title: 'Synthetic chat', updatedAt: '2026-01-01T00:00:00Z',
    sessionId: 'fixture-session', activeRun: { runId: 'fixture-run', clientMessageId: 'fixture-original' },
    messages: [{ id: 'assistant-fixture-run', authorId: partnerId, content: 'Original progress', createdAt: '00:00', runId: 'fixture-run', runState: 'running', isStreaming: true }] }];
  const queued = prototypeReducer(state, { type: 'sendChatGuidance', conversationId: 'fixture-chat', runId: 'fixture-run',
    message: { id: 'fixture-guidance', authorId: ASTERIUM_USER_ID, content: 'New direction', createdAt: '00:01', clientMessageId: 'fixture-guidance-client', runId: 'fixture-run', isGuidance: true, guidanceState: 'queued', status: 'awaiting_confirmation' } });
  const event = (value: Payload<PartnerEvent>, sequence: number): PartnerEvent => ({ protocolVersion: AGENT_PROTOCOL_VERSION, eventId: `fixture-event-${sequence}`,
    connectionSource: 'local_cli', partnerId, conversationId: 'fixture-chat', sessionId: 'fixture-session', runId: 'fixture-run', clientMessageId: 'fixture-original', occurredAt: '2026-01-01T00:02:00Z', sequence, ...value });
  return { queued, event };
}

it('keeps the native reply after submitted guidance when acknowledgement arrives after reply text', () => {
  const { queued, event } = setup();
  const replied = prototypeReducer(queued, { type: 'agentEvent', event: event({ type: 'text.delta', text: 'Updated reply' }, 1) });
  const applied = prototypeReducer(replied, { type: 'agentEvent', event: event({ type: 'guidance.applied', guidanceClientMessageId: 'fixture-guidance-client' }, 2) });
  const complete = prototypeReducer(applied, { type: 'agentEvent', event: event({ type: 'run.completed', finishReason: 'end_turn' }, 3) });
  expect(complete.conversations[0].messages.map(message => message.content)).toEqual(['Original progress', 'New direction', 'Updated reply']);
  expect(complete.conversations[0].messages[1]).toMatchObject({ status: 'delivered', guidanceState: 'applied' });
  expect(complete.conversations[0].activeRun).toBeUndefined();
});

it('retains failed native guidance without claiming delivery or adding another task', () => {
  const { queued } = setup();
  const failed = prototypeReducer(queued, { type: 'failChatGuidance', conversationId: 'fixture-chat', clientMessageId: 'fixture-guidance-client' });
  expect(failed.conversations[0].messages[1]).toMatchObject({ status: 'failed', guidanceState: 'queued' });
  expect(failed.conversations[0].activeRun?.runId).toBe('fixture-run');
  expect(failed.conversations[0].messages).toHaveLength(2);
});
