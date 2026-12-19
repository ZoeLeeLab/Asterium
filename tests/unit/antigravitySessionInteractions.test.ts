// @vitest-environment node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, expect, it, vi } from 'vitest';
import { AGENT_PROTOCOL_VERSION, type PartnerEvent, type ResolveUserInputCommand, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { AntigravityUserInput } from '../../src/main/adapters/AntigravityUserInput';
import { applyAntigravitySelection } from '../../src/main/adapters/AntigravitySessionConfig';
import { antigravityModelCatalog } from '../../src/main/adapters/antigravityModels';
import { AntigravitySessionStateTracker } from '../../src/main/adapters/AntigravitySessionState';
import { AntigravityPermissionPolicy } from '../../src/main/adapters/AntigravityPermissionPolicy';
import { AntigravityNativeEvents } from '../../src/main/adapters/AntigravityNativeEvents';
import { AntigravitySessionService } from '../../src/main/runtime/AntigravitySessionService';
import { isAntigravitySessionState } from '../../src/shared/antigravityModels';
import type { AntigravityAcpClient } from '../../src/main/adapters/AntigravityAcpClient';

const fixture = vi.hoisted(() => ({ sessions: [] as Record<string, unknown>[], calls: [] as string[], params: [] as unknown[] }));
vi.mock('../../src/main/adapters/AntigravityAcpClient', () => ({
  record: (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value : undefined,
  AntigravityAcpClient: class {
    close() { fixture.calls.push('close'); }
    async request(method: string, params: unknown) {
      fixture.calls.push(method);
      fixture.params.push(params);
      if (method === 'initialize') return { protocolVersion: 1, agentInfo: { name: 'Antigravity ACP Server' }, agentCapabilities: { sessionCapabilities: { list: {} } } };
      if (method === 'session/list') return { sessions: fixture.sessions };
      throw Error('unexpected');
    }
  },
}));
beforeEach(() => { fixture.sessions = []; fixture.calls = []; fixture.params = []; });
const options = (category: string, currentValue: string, values: string[]) => ({ id: `native-${category}`, category, type: 'select', currentValue, options: values.map(value => ({ value, name: `Official ${value}` })) });
const state = { configOptions: [options('model', 'fixture-model', ['fixture-model', 'fixture-next']), options('thought_level', 'high', ['low', 'high']), options('mode', 'default', ['default', 'auto', 'plan'])] };
const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'fixture-command', connectionSource: 'local_cli', partnerId: 'fixture-partner', conversationId: 'fixture-conversation', clientMessageId: 'fixture-message', content: { type: 'text', text: 'synthetic' } };
const form = { sessionId: 'fixture-session', mode: 'form', message: 'Choose a synthetic strategy', requestedSchema: { type: 'object', properties: { strategy: { type: 'string', enum: ['small', 'large'], default: 'small' }, count: { type: 'integer', minimum: 1, maximum: 3 }, enabled: { type: 'boolean' }, note: { type: 'string', maxLength: 10 } }, required: ['strategy', 'count', 'enabled'] } };
function input() {
  const events: PartnerEvent[] = [];
  const bridge = new AntigravityUserInput(command, 'fixture-run', 'fixture-session', event => events.push(event as PartnerEvent));
  const response = (answers: Record<string, string[]>): ResolveUserInputCommand => ({ ...command, type: 'user_input.resolve', requestId: (events.at(-1) as { requestId: string }).requestId, runId: 'fixture-run', sessionId: 'fixture-session', answers });
  return { bridge, events, response };
}

it('uses actual model and thought config options rather than legacy model suffixes', async () => {
  expect(antigravityModelCatalog({ ...state, models: { currentModelId: 'old-high', availableModels: [{ modelId: 'old-high' }] } })).toMatchObject({ currentModel: 'fixture-model', currentThinkingLevel: 'high', models: [{ model: 'fixture-model' }, { model: 'fixture-next' }], thinkingLevels: [{ value: 'low' }, { value: 'high' }] });
  let current = structuredClone(state);
  const request = vi.fn(async (_method: string, params: Record<string, unknown>) => {
    current = { configOptions: current.configOptions.map(option => option.id === params.configId ? { ...option, currentValue: String(params.value) } : option) };
    return current;
  });
  const client = { request } as unknown as AntigravityAcpClient;
  await applyAntigravitySelection(client, 'fixture-session', current, { model: 'fixture-next', thinkingLevel: 'low' });
  expect(request.mock.calls.map(call => call[1].configId)).toEqual(['native-model', 'native-thought_level']);
  expect(antigravityModelCatalog(current)).toMatchObject({ currentModel: 'fixture-next', currentThinkingLevel: 'low' });
  await expect(applyAntigravitySelection(client, 'fixture-session', current, { model: 'invented' })).rejects.toThrow('ANTIGRAVITY_MODEL_UNAVAILABLE');
  await expect(applyAntigravitySelection({ request: async () => state } as unknown as AntigravityAcpClient, 'fixture-session', state, { model: 'fixture-next' })).rejects.toThrow('ANTIGRAVITY_CONFIG_UNCONFIRMED');
});

it('sets native Plan independently from Full and rejects unavailable Plan', async () => {
  const policy = new AntigravityPermissionPolicy(state);
  const request = vi.fn(async () => ({ configOptions: [options('mode', 'plan', ['default', 'auto', 'plan'])] }));
  await policy.apply({ request } as unknown as AntigravityAcpClient, 'fixture-session', 'full', 'plan');
  expect(request).toHaveBeenCalledWith('session/set_config_option', { sessionId: 'fixture-session', configId: 'native-mode', value: 'plan' });
  await expect(new AntigravityPermissionPolicy({ configOptions: [options('mode', 'default', ['default'])] }).apply({ request } as unknown as AntigravityAcpClient, 'fixture-session', 'read_only', 'plan')).rejects.toThrow('UNAVAILABLE');
});

it('keeps bounded native commands and maps plan steps without inventing user approvals', () => {
  const tracker = new AntigravitySessionStateTracker(); tracker.merge(state);
  tracker.update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact', description: 'Official compact' }, { name: '../execute', description: 'invalid' }, { name: 'compact' }] });
  expect(tracker.snapshot().commands).toEqual([{ name: 'compact', description: 'Official compact' }]);
  expect(isAntigravitySessionState(tracker.snapshot())).toBe(true);
  expect(isAntigravitySessionState({ ...tracker.snapshot(), commands: Array(65).fill({ name: 'x', description: '' }) })).toBe(false);
  expect(new AntigravityNativeEvents().update({ sessionUpdate: 'plan', entries: [{ content: 'Read fixture', status: 'completed' }, { content: 'Summarize', status: 'in_progress' }] })).toMatchObject([{ type: 'plan.updated', status: 'executing', steps: [{ status: 'completed' }, { status: 'in_progress' }] }]);
});

it('returns typed form values, preserves exact options, and rejects replayed answers', async () => {
  const { bridge, events, response } = input();
  const pending = bridge.request(form);
  const event = events[0]; if (event.type !== 'user_input.requested') throw Error('missing form');
  expect(event.canDecline).toBe(true); expect(event.questions[0].allowCustom).toBe(false);
  expect(event.questions[3].optional).toBe(true);
  const answers = Object.fromEntries(event.questions.map((question, index) => [question.id, [['large'], ['2'], ['true'], []][index]]));
  const reply = response(answers);
  expect(() => bridge.resolve({ ...reply, runId: 'other-run' })).toThrow('NOT_PENDING');
  expect(() => bridge.resolve({ ...reply, answers: { ...answers, [event.questions[1].id]: ['99'] } })).toThrow('INVALID');
  bridge.resolve(reply);
  await expect(pending).resolves.toEqual({ action: 'accept', content: { strategy: 'large', count: 2, enabled: true } });
  expect(() => bridge.resolve(reply)).toThrow('NOT_PENDING');
});

it('declines and cancels native forms without silently approving them', async () => {
  const { bridge, response } = input();
  const first = bridge.request(form), second = bridge.request(form);
  bridge.resolve(response({})); await expect(first).resolves.toEqual({ action: 'decline' });
  bridge.close(); await expect(second).resolves.toEqual({ action: 'cancel' });
  await expect(bridge.request(form)).resolves.toEqual({ action: 'cancel' });
});

it('maps native labelled single and multiple choices to their exact protocol values', async () => {
  const { bridge, events, response } = input();
  const pending = bridge.request({ ...form, requestedSchema: { type: 'object', properties: {
    color: { type: 'string', oneOf: [{ const: '1', title: 'Blue' }, { const: '2', title: 'Green' }], default: '2' },
    accents: { type: 'array', items: { type: 'string', anyOf: [{ const: 'a', title: 'Gold' }, { const: 'b', title: 'Silver' }] }, minItems: 1, maxItems: 2 },
    color_other: { type: 'string', title: 'Other' },
  }, required: ['color', 'accents'] } });
  const event = events[0]; if (event.type !== 'user_input.requested') throw Error('missing form');
  expect(event.questions[0]).toMatchObject({ options: [{ label: 'Blue' }, { label: 'Green' }], defaultAnswer: 'Green', allowCustom: false });
  expect(event.questions[1]).toMatchObject({ multiple: true, options: [{ label: 'Gold' }, { label: 'Silver' }] });
  const answers = { [event.questions[0].id]: ['Green'], [event.questions[1].id]: ['Silver', 'Gold'] };
  expect(() => bridge.resolve(response({ ...answers, [event.questions[0].id]: ['2'] }))).toThrow('INVALID');
  expect(() => bridge.resolve(response({ ...answers, [event.questions[1].id]: ['Gold', 'Gold'] }))).toThrow('INVALID');
  bridge.resolve(response(answers));
  await expect(pending).resolves.toEqual({ action: 'accept', content: { color: '2', accents: ['b', 'a'] } });
});

it('cancels ambiguous native labels rather than sending the wrong option value', async () => {
  const { bridge, events } = input();
  for (const variants of [
    [{ const: '1', title: 'Same' }, { const: '2', title: 'Same' }],
    [{ const: '1', title: 'One' }, { const: '1', title: 'Again' }],
    [{ const: '1', title: 'One', unsupported: true }],
  ]) await expect(bridge.request({ ...form, requestedSchema: { type: 'object', properties: { choice: { type: 'string', oneOf: variants } } } })).resolves.toEqual({ action: 'cancel' });
  expect(events).toEqual([]);
});

it('does not advertise URL handling or accept unsupported and sensitive schemas', async () => {
  const { bridge, events } = input();
  for (const value of [{ ...form, sessionId: 'other-session' }, { ...form, mode: 'url', url: 'https://example.com' }, { ...form, requestedSchema: { type: 'object', properties: { token: { type: 'string' } } } }, { ...form, requestedSchema: { type: 'object', properties: { nested: { type: 'object' } } } }]) await expect(bridge.request(value)).resolves.toEqual({ action: 'cancel' });
  expect(events).toEqual([]);
});

it('filters official session results by authorized cwd even when server ignores filtering', async () => {
  const root = path.resolve('synthetic-workspace');
  fixture.sessions = [{ sessionId: 'fixture-allowed', cwd: root, title: 'Synthetic session' }, { sessionId: 'fixture-other', cwd: path.resolve('other-workspace'), title: 'Hidden' }, { sessionId: 'fixture-allowed', cwd: root }];
  const service = new AntigravitySessionService();
  expect(await service.list('fixture-cli', root)).toEqual({ sessions: [{ sessionId: 'fixture-allowed', title: 'Synthetic session' }] });
  await service.assertSession('fixture-cli', root, 'fixture-allowed');
  fixture.sessions = [{ sessionId: 'fixture-encoded', cwd: process.platform === 'win32' ? pathToFileURL(root).pathname : pathToFileURL(root).href, title: 'Encoded synthetic root' }];
  expect((await service.list('fixture-cli', root)).sessions[0]?.sessionId).toBe('fixture-encoded');
  await expect(service.assertSession('fixture-cli', root, 'fixture-other')).rejects.toThrow('WORKSPACE_MISMATCH');
  expect(fixture.calls).not.toContain('session/new'); expect(fixture.calls).not.toContain('session/prompt');
  service.dispose(); await expect(service.list('fixture-cli', root)).rejects.toThrow('CLOSED');
});

it('discovers only valid public session metadata without creating, loading or granting a session', async () => {
  const a = path.resolve('fixture-A'), b = path.resolve('fixture-B');
  fixture.sessions = [{ sessionId: 'fixture-A', cwd: pathToFileURL(a).href }, { sessionId: 'fixture-B', cwd: b },
    { sessionId: 'relative', cwd: './relative' }, { sessionId: 'invalid-uri', cwd: 'file:%invalid' }, { sessionId: 'fixture-A', cwd: a }];
  const service = new AntigravitySessionService();
  expect((await service.discover('fixture-cli', path.resolve('fixture-launch'), undefined, 'fixture-cursor')).sessions).toEqual([
    { sessionId: 'fixture-A', cwd: a, title: 'Antigravity 会话' }, { sessionId: 'fixture-B', cwd: b, title: 'Antigravity 会话' },
  ]);
  expect(fixture.calls).toEqual(['initialize', 'session/list', 'close']);
  expect(fixture.params[1]).toEqual({ cursor: 'fixture-cursor' });
  service.dispose();
});
