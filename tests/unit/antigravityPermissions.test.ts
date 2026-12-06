import { describe, expect, it, vi } from 'vitest';
import { AntigravityPermissions } from '../../src/main/adapters/AntigravityPermissions';
import type { AntigravityEventPayload } from '../../src/main/adapters/AntigravityNativeEvents';
import { AGENT_PROTOCOL_VERSION, type ResolveAuthorizationCommand, type SendMessageCommand } from '../../src/shared/agentProtocol';

const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'cmd',
  partnerId: 'synthetic-partner', conversationId: 'synthetic-chat', clientMessageId: 'synthetic-message',
  connectionSource: 'local_cli', content: { type: 'text', text: 'synthetic test' } };
const options = [{ optionId: 'original-yes', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'original-no', name: 'Deny', kind: 'reject_once' },
  { optionId: 'original-always', name: 'Always allow this rule', kind: 'allow_always' }];
const request = { sessionId: 'session', options, toolCall: { toolCallId: 'tool', title: 'List fixture directory', kind: 'execute', rawInput: { command: 'Get-ChildItem' } } };

function fixture() {
  const events: AntigravityEventPayload[] = [];
  const owner = new AntigravityPermissions(command, 'run', 'session', event => events.push(event));
  const response = (): ResolveAuthorizationCommand => ({ ...command, type: 'authorization.resolve', runId: 'run', sessionId: 'session',
    authorizationId: (events.at(-1) as { authorizationId: string }).authorizationId, decision: 'allow_once', nativeOptionId: 'original-yes' });
  return { owner, events, response };
}

describe('native ACP approval ownership', () => {
  it('denies basic mutations in read-only and approves only current, valid one-time requests in Full', async () => {
    const emit = vi.fn();
    const readOnly = new AntigravityPermissions({ ...command, execution: { permissionMode: 'read_only', planMode: 'default' } }, 'run', 'session', emit);
    expect(await readOnly.request(request)).toEqual({ outcome: { outcome: 'selected', optionId: 'original-no' } });
    expect(readOnly.denied).toBe(true); expect(emit).not.toHaveBeenCalled();
    const full = new AntigravityPermissions({ ...command, execution: { permissionMode: 'full', planMode: 'default' } }, 'run', 'session', emit);
    expect(await full.request({ ...request, sessionId: 'other' })).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(await full.request({ ...request, toolCall: {} })).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(await full.request({ ...request, options: options.filter(option => option.kind !== 'allow_once') })).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(await full.request(request)).toEqual({ outcome: { outcome: 'selected', optionId: 'original-yes' } });
    full.close();
    expect(await full.request(request)).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(emit).not.toHaveBeenCalled();
  });
  it('returns the exact original option, rejects mismatched identities and duplicates', async () => {
    const { owner, response, events } = fixture();
    const pending = owner.request(request), answer = response();
    expect(events[0]).toMatchObject({ type: 'authorization.requested', nativeOptions: options });
    for (const field of ['runId', 'sessionId', 'partnerId', 'conversationId', 'clientMessageId', 'authorizationId'] as const) {
      expect(() => owner.resolve({ ...answer, [field]: 'other' })).toThrow('AUTHORIZATION_NOT_PENDING');
    }
    expect(() => owner.resolve({ ...answer, nativeOptionId: 'invented' })).toThrow('AUTHORIZATION_OPTION_INVALID');
    expect(() => owner.resolve({ ...answer, nativeOptionId: 'original-no' })).toThrow('AUTHORIZATION_OPTION_INVALID');
    owner.resolve({ ...answer, nativeOptionId: 'original-always' });
    expect(await pending).toEqual({ outcome: { outcome: 'selected', optionId: 'original-always' } });
    expect(() => owner.resolve(answer)).toThrow('AUTHORIZATION_NOT_PENDING');
  });

  it('serializes parallel requests and never allows cancelled or late requests', async () => {
    const { owner, response, events } = fixture();
    const first = owner.request(request), firstAnswer = response();
    const second = owner.request(request);
    expect(events).toHaveLength(1);
    owner.resolve({ ...firstAnswer, decision: 'deny', nativeOptionId: 'original-no' });
    expect(await first).toEqual({ outcome: { outcome: 'selected', optionId: 'original-no' } });
    expect(events.map(event => event.type)).toEqual(['authorization.requested', 'authorization.resolved', 'authorization.requested']);
    const secondAnswer = response(); owner.close();
    expect(await second).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(await owner.request(request)).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(() => owner.resolve(secondAnswer)).toThrow('AUTHORIZATION_NOT_PENDING');
  });

  it('does not expose foreign-session, unknown-kind or duplicate-option approvals', async () => {
    const { owner, events } = fixture();
    for (const params of [{ ...request, sessionId: 'foreign' }, { ...request, options: [...options, options[0]] },
      { ...request, options: [{ optionId: 'unsafe', name: 'Unknown', kind: 'allow_everything' }] }]) {
      expect(await owner.request(params)).toEqual({ outcome: { outcome: 'cancelled' } });
    }
    expect(events).toHaveLength(0);
  });
});
