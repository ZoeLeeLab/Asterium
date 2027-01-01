import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_PROTOCOL_VERSION, type PartnerEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { AntigravityAdapter } from '../../src/main/adapters/AntigravityAdapter';
import { AntigravityInstallation } from '../../src/main/runtime/AntigravityInstallation';
import { AntigravityModelService } from '../../src/main/runtime/AntigravityModelService';
import { antigravityModelCatalog } from '../../src/main/adapters/antigravityModels';

const fixture = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; params: Record<string, unknown> }>,
  loginRequired: false,
  verificationRequired: false,
  stayPending: false,
  modelFailure: false,
  chunks: [] as Array<{ kind: string; text: string; sessionId?: string }>,
  promptError: false, emptyPrompt: false,
  ignoreCancel: false,
  newSessionError: '',
  unknownAgent: false, modernSession: false,
  permissionModes: ['default', 'auto'], permissionFailure: false, permissionMismatch: false,
  launches: [] as Array<{ native: boolean; mode: string }>,
}));
vi.mock('../../src/main/adapters/AntigravityAcpClient', () => ({
  record: (value: unknown) => typeof value === 'object' && value !== null ? value : undefined,
  AntigravityAcpClient: class {
    constructor(_executable: string, _cwd: string, _data?: string, _proxy?: string, native = false, mode = 'manual') { fixture.launches.push({ native, mode }); }
    closed = false;
    finishPrompts: Array<(result: { stopReason: string }) => void> = [];
    onUpdate?: (value: unknown) => void;
    close() { this.closed = true; for (const finish of this.finishPrompts) finish({ stopReason: 'cancelled' }); }
    notify(method: string, params: Record<string, unknown>) {
      fixture.calls.push({ method, params });
      if (!fixture.ignoreCancel) for (const finish of this.finishPrompts) finish({ stopReason: 'cancelled' });
    }
    async request(method: string, params: Record<string, unknown>) {
      fixture.calls.push({ method, params });
      if (method === 'initialize') return { protocolVersion: 1, agentInfo: { name: fixture.unknownAgent ? 'Unknown runtime' : 'Antigravity ACP Server' }, agentCapabilities: { loadSession: true, ...(fixture.modernSession ? { sessionCapabilities: { resume: {}, close: {}, additionalDirectories: {} } } : {}) } };
      const configOptions = (currentValue = 'default') => [{ id: 'fixture-mode', category: 'mode', type: 'select', currentValue, options: fixture.permissionModes.map(value => ({ value, name: value })) }];
      if (method === 'session/set_config_option') {
        if (fixture.permissionFailure) throw new Error('ANTIGRAVITY_ACP_REQUEST_FAILED');
        return { configOptions: configOptions(fixture.permissionMismatch ? 'plan' : String(params.value)) };
      }
      if (method === 'session/new') {
        if (fixture.newSessionError) throw new Error(fixture.newSessionError);
        if (fixture.loginRequired) throw new Error('ANTIGRAVITY_LOGIN_REQUIRED');
        if (fixture.modernSession) this.onUpdate?.({ sessionId: 'synthetic-session', update: { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact' }] } });
        return { sessionId: 'synthetic-session', configOptions: configOptions(), models: { currentModelId: 'fixture-high', availableModels: [
          { modelId: 'fixture-high', name: 'Fixture High' }, { modelId: 'fixture-low', name: 'Fixture Low' },
        ] } };
      }
      if (method === 'session/close') return {};
      if (method === 'session/load' || method === 'session/resume') return { configOptions: configOptions(), models: { currentModelId: 'fixture-high', availableModels: [
        { modelId: 'fixture-high', name: 'Fixture High' }, { modelId: 'fixture-low', name: 'Fixture Low' },
      ] } };
      if (method === 'session/set_model') {
        if (fixture.modelFailure) throw new Error('ANTIGRAVITY_ACP_REQUEST_FAILED');
        return {};
      }
      if (method === 'session/prompt') {
        if (fixture.emptyPrompt) return { stopReason: 'end_turn' };
        if (fixture.stayPending) return new Promise<{ stopReason: string }>(resolve => { this.finishPrompts.push(resolve); });
        if (fixture.chunks.length) {
          for (const chunk of fixture.chunks) this.onUpdate?.({ sessionId: chunk.sessionId ?? 'synthetic-session', update: {
            sessionUpdate: chunk.kind, content: { type: 'text', text: chunk.text },
          } });
          if (fixture.promptError) throw new Error('ANTIGRAVITY_ACP_REQUEST_FAILED');
          return { stopReason: 'end_turn' };
        }
        this.onUpdate?.({ sessionId: 'other-session', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'unrelated' } } });
        this.onUpdate?.({ sessionId: 'synthetic-session', update: { sessionUpdate: 'agent_message_chunk', content: {
          type: 'text', text: fixture.verificationRequired ? '⚠ Verification Required' : 'test reply',
        } } });
        return { stopReason: 'end_turn' };
      }
      throw new Error('unexpected call');
    }
  },
}));

const command: SendMessageCommand = {
  type: 'message.send', protocolVersion: AGENT_PROTOCOL_VERSION, commandId: 'synthetic-command',
  partnerId: 'synthetic-partner', conversationId: 'synthetic-chat',
  connectionSource: 'local_cli', clientMessageId: 'synthetic-message',
  content: { type: 'text', text: 'test prompt' },
};

describe('Antigravity CLI discovery', () => {
  let directory: string;
  const name = process.platform === 'win32' ? 'agy.exe' : 'agy';

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'antigravity-discovery-'));
    vi.stubEnv('LOCALAPPDATA', directory);
    vi.stubEnv('HOME', directory);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it('finds agy in an absolute PATH entry for a new profile', async () => {
    const executable = path.join(directory, name);
    await writeFile(executable, '');
    vi.stubEnv('PATH', [path.join('relative', 'bin'), `"${directory}"`].join(path.delimiter));
    const installation = new AntigravityInstallation(() => directory, async () => undefined);
    expect(await installation.executable()).toBe(await realpath(executable));
  });

  it('explains how to choose agy if its configured location no longer exists', async () => {
    await writeFile(path.join(directory, 'antigravity-installation.json'), JSON.stringify(path.join(directory, 'missing', name)));
    vi.stubEnv('PATH', '.');
    const installation = new AntigravityInstallation(() => directory, async () => undefined);
    expect(await installation.detect()).toEqual({ installed: false, error: expect.stringContaining('选择 agy') });
  });
});

describe('Antigravity ACP text chat', () => {
  let directory: string;
  let adapter: AntigravityAdapter;
  beforeEach(async () => {
    fixture.calls.length = 0;
    fixture.loginRequired = false;
    fixture.verificationRequired = false;
    fixture.stayPending = false;
    fixture.modelFailure = false;
    fixture.chunks = []; fixture.promptError = false; fixture.emptyPrompt = false; fixture.ignoreCancel = false;
    fixture.newSessionError = '';
    fixture.unknownAgent = false; fixture.modernSession = false; fixture.permissionModes = ['default', 'auto']; fixture.permissionFailure = false; fixture.permissionMismatch = false; fixture.launches = [];
    directory = await mkdtemp(path.join(os.tmpdir(), 'asterium-antigravity-test-'));
    adapter = new AntigravityAdapter('fixture-agy', directory, directory);
  });
  afterEach(async () => {
    await adapter.dispose();
    await rm(directory, { recursive: true, force: true });
  });

  async function readEvents(input: SendMessageCommand): Promise<PartnerEvent[]> {
    const events: PartnerEvent[] = [];
    for await (const event of adapter.sendMessage(input)) events.push(event);
    return events;
  }

  it('resumes without history replay, forwards granted roots, and closes only its native session', async () => {
    fixture.modernSession = true;
    await adapter.dispose();
    adapter = new AntigravityAdapter('fixture-agy', directory, directory, undefined, undefined, [], [directory]);
    await readEvents({ ...command, sessionId: 'synthetic-session' });
    expect(fixture.calls.find(call => call.method === 'session/resume')).toMatchObject({ params: { sessionId: 'synthetic-session', cwd: directory, additionalDirectories: [directory], mcpServers: [] } });
    expect(fixture.calls.some(call => call.method === 'session/load')).toBe(false);
    await adapter.dispose();
    expect(fixture.calls.filter(call => call.method === 'session/close')).toEqual([{ method: 'session/close', params: { sessionId: 'synthetic-session' } }]);
  });

  it.each(['/compact', '/compact preserve the synthetic marker'])('accepts advertised native compact acknowledgement for %s without swallowing ordinary empty replies', async text => {
    fixture.modernSession = true; fixture.emptyPrompt = true;
    const events = await readEvents({ ...command, content: { type: 'text', text } });
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool.completed', outcome: 'success', summary: '官方已结束 /compact' }));
    expect(events.at(-1)?.type).toBe('run.completed');
    const ordinary = await readEvents({ ...command, sessionId: 'synthetic-session' });
    expect(ordinary.at(-1)).toMatchObject({ type: 'run.failed', error: { code: 'ANTIGRAVITY_ACP_EMPTY' } });
  });

  it('supplies the reply format on the first successful desktop prompt only', async () => {
    const input = { ...command, replyFormat: 'asterium' as const };
    for await (const event of adapter.sendMessage(input)) expect(event.type).not.toBe('run.failed');
    for await (const event of adapter.sendMessage({ ...input, sessionId: 'synthetic-session', clientMessageId: 'again' })) expect(event.type).not.toBe('run.failed');
    const prompts = fixture.calls.filter(c => c.method === 'session/prompt').map(c => c.params.prompt);
    expect(JSON.stringify(prompts[0])).toContain('```asterium');
    expect(prompts[1]).toEqual([command.content]);
  });

  it('steers only the current live run without replaying or interrupting the prompt', async () => {
    fixture.stayPending = true;
    const iterator = adapter.sendMessage(command)[Symbol.asyncIterator]();
    const bound = (await iterator.next()).value!;
    const accepted = (await iterator.next()).value!;
    expect(accepted.type).toBe('message.accepted');
    const guidance = { ...command, type: 'guidance.send' as const, clientMessageId: 'synthetic-guidance', runId: bound.runId, sessionId: bound.sessionId, content: { type: 'text' as const, text: 'next synthetic turn' } };
    await expect(adapter.sendGuidance({ ...guidance, runId: 'other-run' })).rejects.toThrow('NOT_AVAILABLE');
    const steering = adapter.sendGuidance(guidance);
    const rejectedAfterCancel = expect(steering).rejects.toThrow('NOT_AVAILABLE');
    expect(fixture.calls.filter(call => call.method === 'session/prompt')).toHaveLength(2);
    await adapter.cancel({ ...command, type: 'run.cancel', runId: bound.runId, sessionId: bound.sessionId });
    expect((await iterator.next()).value).toMatchObject({ type: 'run.cancelled' });
    expect((await iterator.next()).done).toBe(true);
    await rejectedAfterCancel;
    await expect(adapter.sendGuidance(guidance)).rejects.toThrow('NOT_AVAILABLE');
  });

  it('does not start an unrestricted conversation when the native runtime cannot be negotiated', async () => {
    fixture.unknownAgent = true;
    expect(await readEvents(command)).toContainEqual(expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({ technicalDetail: expect.stringContaining('ANTIGRAVITY_NATIVE_BRIDGE_UNAVAILABLE') }) }));
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize']);
  });

  it('binds the native session and streams only replies for that session', async () => {
    expect((await readEvents(command)).map(event => event.type)).toEqual(['session.bound', 'message.accepted', 'text.delta', 'run.completed']);
    expect(await readEvents({ ...command, sessionId: 'synthetic-session' })).toContainEqual(expect.objectContaining({ type: 'text.delta', text: 'test reply' }));
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'initialize', 'session/new', 'session/set_config_option', 'session/prompt', 'session/set_config_option', 'session/prompt']);
    expect(fixture.calls[4].params).toEqual({ sessionId: 'synthetic-session', prompt: [{ type: 'text', text: 'test prompt' }] });
  });

  it('preserves a safe failure category and phase without treating a failed initialization as a model-fetch requirement', async () => {
    fixture.newSessionError = 'ANTIGRAVITY_ACP_TIMEOUT';
    const events = await readEvents(command);
    expect(events).toContainEqual(expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({
      code: 'ANTIGRAVITY_CHAT_FAILED', technicalDetail: 'ANTIGRAVITY_ACP_TIMEOUT · session/new',
    }) }));
    expect(fixture.calls.some(call => call.method === 'session/prompt')).toBe(false);
    fixture.newSessionError = '';
    expect(await readEvents(command)).toContainEqual(expect.objectContaining({ type: 'run.completed' }));
  });

  it('does not expose arbitrary CLI error text in the diagnostic detail', async () => {
    fixture.newSessionError = 'synthetic confidential detail';
    const events = await readEvents(command);
    expect(events).toContainEqual(expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({
      technicalDetail: 'ANTIGRAVITY_ACP_UNKNOWN · session/new',
    }) }));
    expect(JSON.stringify(events)).not.toContain(fixture.newSessionError);
  });

  it('reloads the specified native session and reports login failures without submitting a prompt', async () => {
    expect(await readEvents({ ...command, sessionId: 'synthetic-session' })).toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(fixture.calls[2]).toEqual({ method: 'session/load', params: { cwd: directory, mcpServers: [], sessionId: 'synthetic-session' } });
    await adapter.dispose();
    fixture.calls.length = 0;
    fixture.loginRequired = true;
    expect(await readEvents(command)).toEqual([expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({ code: 'ANTIGRAVITY_LOGIN_REQUIRED' }) })]);
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'initialize', 'session/new']);
  });

  it('surfaces the official verification banner as an authorization failure', async () => {
    fixture.verificationRequired = true;
    const events = await readEvents(command);
    expect(events.map(event => event.type)).toEqual(['session.bound', 'message.accepted', 'run.failed']);
    expect(events.at(-1)).toMatchObject({ error: { code: 'ANTIGRAVITY_VERIFICATION_REQUIRED', stage: 'authorization' } });
  });

  it('applies a reported model before prompting and keeps the choice for the next turn', async () => {
    const execution = { permissionMode: 'read_only', planMode: 'default', antigravityModel: { model: 'fixture-low' } } as const;
    const events = await readEvents({ ...command, execution });
    expect(events).toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(events[0]).toMatchObject({ type: 'session.bound', model: 'fixture-high', modelSource: 'runtime' });
    expect(events[1]).toMatchObject({ type: 'extension.event', namespace: 'asterium.runtime', name: 'model_observed', payload: { model: 'fixture-low', source: 'runtime' } });
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'initialize', 'session/new', 'session/set_config_option', 'session/set_model', 'session/prompt']);
    expect(fixture.calls[4].params).toEqual({ sessionId: 'synthetic-session', modelId: 'fixture-low' });
    await readEvents({ ...command, sessionId: 'synthetic-session', execution });
    expect(fixture.calls.filter(call => call.method === 'session/set_model')).toHaveLength(1);
  });

  it('maps only official foreground thoughts and batches high-frequency chunks without leaking tools or history', async () => {
    fixture.chunks = [
      { kind: 'agent_thought_chunk', text: 'old history', sessionId: 'other-session' },
      ...Array.from({ length: 4000 }, () => ({ kind: 'agent_thought_chunk', text: '思' })),
      ...Array.from({ length: 4000 }, () => ({ kind: 'agent_message_chunk', text: '文' })),
      { kind: 'tool_call', text: 'not an allowed tool' },
    ];
    const events = await readEvents(command);
    expect(events.map(item => item.type)).toEqual(['session.bound', 'message.accepted', 'reasoning.started', 'reasoning.delta', 'reasoning.completed', 'text.delta', 'run.completed']);
    expect(events.find(item => item.type === 'reasoning.delta')).toMatchObject({ text: '思'.repeat(4000) });
    expect(events.find(item => item.type === 'text.delta')).toMatchObject({ text: '文'.repeat(4000) });
    expect(events.map(item => item.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('closes a reasoning phase as interrupted before reporting a prompt error', async () => {
    fixture.chunks = [{ kind: 'agent_thought_chunk', text: '合成思考' }]; fixture.promptError = true;
    const events = await readEvents(command);
    expect(events.slice(-2)).toEqual([
      expect.objectContaining({ type: 'reasoning.completed', outcome: 'interrupted' }),
      expect.objectContaining({ type: 'run.failed' }),
    ]);
  });

  it('reports retained thinking truncation and does not repeat it in the next turn', async () => {
    fixture.chunks = [{ kind: 'agent_thought_chunk', text: 'x'.repeat(210_000) }, { kind: 'agent_message_chunk', text: 'done' }];
    const first = await readEvents(command);
    expect(first.find(item => item.type === 'reasoning.completed')).toMatchObject({ truncated: true });
    fixture.chunks = [{ kind: 'agent_thought_chunk', text: 'new' }, { kind: 'agent_message_chunk', text: 'reply' }];
    const second = await readEvents({ ...command, sessionId: 'synthetic-session' });
    expect(second.find(item => item.type === 'reasoning.completed')).toMatchObject({ truncated: false });
    expect(second.find(item => item.type === 'reasoning.started')?.eventId).not.toBe(first.find(item => item.type === 'reasoning.started')?.eventId);
  });

  it('loads the original session before applying its saved model', async () => {
    await readEvents({ ...command, sessionId: 'synthetic-session', execution: { permissionMode: 'read_only', planMode: 'default', antigravityModel: { model: 'fixture-low' } } });
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'initialize', 'session/load', 'session/set_config_option', 'session/set_model', 'session/prompt']);
  });

  it('never prompts with an unreported model or after a rejected switch', async () => {
    const execution = { permissionMode: 'read_only', planMode: 'default', antigravityModel: { model: 'invented-model' } } as const;
    expect(await readEvents({ ...command, execution })).toContainEqual(expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({ message: expect.stringContaining('重新打开模型选择框') }) }));
    expect(fixture.calls.some(call => call.method === 'session/prompt')).toBe(false);
    fixture.modelFailure = true;
    await readEvents({ ...command, sessionId: 'synthetic-session', execution: { ...execution, antigravityModel: { model: 'fixture-low' } } });
    expect(fixture.calls.some(call => call.method === 'session/prompt')).toBe(false);
  });

  it('applies native modes and reloads the same thread when entering or leaving Full and read-only', async () => {
    for (const [index, permissionMode] of (['manual', 'automatic', 'full', 'read_only', 'manual'] as const).entries()) {
      const events = await readEvents({ ...command, ...(index ? { sessionId: 'synthetic-session' } : {}), execution: { permissionMode, planMode: 'default' } });
      expect(events.at(-1)?.type).toBe('run.completed');
      expect(events.find(event => event.type === 'session.bound')).toMatchObject({ sessionId: 'synthetic-session', nativePermissionModes: ['read_only', 'manual', 'automatic', 'full'] });
    }
    expect(fixture.calls.filter(call => call.method === 'session/set_config_option').map(call => call.params.value)).toEqual(['default', 'auto', 'default', 'default', 'default']);
    expect(fixture.calls.filter(call => call.method === 'session/load')).toHaveLength(3);
    expect(fixture.launches.filter(item => item.native).map(item => item.mode)).toEqual(['manual', 'full', 'read_only', 'manual']);
  });

  it('never submits a prompt after an unavailable, failed or unconfirmed native permission change', async () => {
    const execution = { permissionMode: 'automatic', planMode: 'default' } as const;
    fixture.permissionModes = ['default'];
    expect(await readEvents({ ...command, execution })).toContainEqual(expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({ code: 'ANTIGRAVITY_PERMISSION_MODE_FAILED' }) }));
    fixture.permissionModes = ['default', 'auto']; fixture.permissionFailure = true;
    expect((await readEvents({ ...command, execution })).at(-1)?.type).toBe('run.failed');
    fixture.permissionFailure = false; fixture.permissionMismatch = true;
    expect((await readEvents({ ...command, execution })).at(-1)?.type).toBe('run.failed');
    expect(fixture.calls.some(call => call.method === 'session/prompt')).toBe(false);
  });

  it('deduplicates metadata reads and disposes without sending a prompt', async () => {
    const service = new AntigravityModelService();
    const first = service.list('fixture-agy', directory, directory);
    expect(service.list('fixture-agy', directory, directory)).toBe(first);
    expect(await first).toMatchObject({ currentModel: 'fixture-high', models: expect.arrayContaining([{ model: 'fixture-low', displayName: 'Fixture Low' }]) });
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'session/new']);
    service.dispose();
    await expect(service.list('fixture-agy', directory, directory)).rejects.toThrow('ANTIGRAVITY_ACP_CLOSED');
  });

  it('ignores malformed, duplicate and unreported model entries', () => {
    expect(antigravityModelCatalog({ models: { currentModelId: {}, availableModels: [null, { modelId: '--flag' }, { modelId: 'valid', name: 'Valid' }, { modelId: 'valid', name: 'Duplicate' }] } })).toEqual({ models: [{ model: 'valid', displayName: 'Valid' }] });
    expect(antigravityModelCatalog({})).toEqual({ models: [] });
  });

  it('cancels only the active ACP session', async () => {
    fixture.stayPending = true;
    const events = adapter.sendMessage(command)[Symbol.asyncIterator]();
    const first = (await events.next()).value as PartnerEvent;
    expect(first.type).toBe('session.bound');
    expect((await events.next()).value).toMatchObject({ type: 'message.accepted' });
    await adapter.cancel({ ...command, type: 'run.cancel', runId: 'different-run', sessionId: first.sessionId });
    expect(fixture.calls.at(-1)?.method).toBe('session/prompt');
    await adapter.cancel({ ...command, type: 'run.cancel', runId: first.runId, sessionId: first.sessionId });
    expect(fixture.calls.at(-1)).toEqual({ method: 'session/cancel', params: { sessionId: 'synthetic-session' } });
    expect((await events.next()).value).toMatchObject({ type: 'run.cancelled' });
    await events.return?.();
  });

  it('settles cancellation by closing an unresponsive official request within the existing timeout', async () => {
    vi.useFakeTimers();
    fixture.stayPending = true; fixture.ignoreCancel = true;
    const events = adapter.sendMessage(command)[Symbol.asyncIterator]();
    try {
      const first = (await events.next()).value as PartnerEvent;
      await events.next();
      const next = events.next();
      await adapter.cancel({ ...command, type: 'run.cancel', runId: first.runId, sessionId: first.sessionId });
      await vi.advanceTimersByTimeAsync(2500);
      expect((await next).value).toMatchObject({ type: 'run.cancelled' });
      await events.return?.();
      expect(vi.getTimerCount()).toBe(0);
    } finally { await events.return?.(); vi.useRealTimers(); }
  });
});
