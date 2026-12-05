import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_PROTOCOL_VERSION, type PartnerEvent, type SendMessageCommand } from '../../src/shared/agentProtocol';
import { AntigravityAdapter } from '../../src/main/adapters/AntigravityAdapter';
import { AntigravityInstallation } from '../../src/main/runtime/AntigravityInstallation';

const fixture = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; params: Record<string, unknown> }>,
  loginRequired: false,
  verificationRequired: false,
  stayPending: false,
}));
vi.mock('../../src/main/adapters/AntigravityAcpClient', () => ({
  record: (value: unknown) => typeof value === 'object' && value !== null ? value : undefined,
  AntigravityAcpClient: class {
    closed = false;
    finishPrompt?: (result: { stopReason: string }) => void;
    onUpdate?: (value: unknown) => void;
    close() { this.closed = true; }
    notify(method: string, params: Record<string, unknown>) {
      fixture.calls.push({ method, params });
      this.finishPrompt?.({ stopReason: 'cancelled' });
    }
    async request(method: string, params: Record<string, unknown>) {
      fixture.calls.push({ method, params });
      if (method === 'initialize') return { protocolVersion: 1, agentCapabilities: { loadSession: true } };
      if (method === 'session/new') {
        if (fixture.loginRequired) throw new Error('ANTIGRAVITY_LOGIN_REQUIRED');
        return { sessionId: 'synthetic-session' };
      }
      if (method === 'session/load') return {};
      if (method === 'session/prompt') {
        if (fixture.stayPending) return new Promise<{ stopReason: string }>(resolve => { this.finishPrompt = resolve; });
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

  it('binds the native session and streams only replies for that session', async () => {
    expect((await readEvents(command)).map(event => event.type)).toEqual(['session.bound', 'message.accepted', 'text.delta', 'run.completed']);
    expect(await readEvents({ ...command, sessionId: 'synthetic-session' })).toContainEqual(expect.objectContaining({ type: 'text.delta', text: 'test reply' }));
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'session/new', 'session/prompt', 'session/prompt']);
    expect(fixture.calls[2].params).toEqual({ sessionId: 'synthetic-session', prompt: [{ type: 'text', text: 'test prompt' }] });
  });

  it('reloads the specified native session and reports login failures without submitting a prompt', async () => {
    expect(await readEvents({ ...command, sessionId: 'synthetic-session' })).toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(fixture.calls[1]).toEqual({ method: 'session/load', params: { cwd: directory, mcpServers: [], sessionId: 'synthetic-session' } });
    await adapter.dispose();
    fixture.calls.length = 0;
    fixture.loginRequired = true;
    expect(await readEvents(command)).toEqual([expect.objectContaining({ type: 'run.failed', error: expect.objectContaining({ code: 'ANTIGRAVITY_LOGIN_REQUIRED' }) })]);
    expect(fixture.calls.map(call => call.method)).toEqual(['initialize', 'session/new']);
  });

  it('surfaces the official verification banner as an authorization failure', async () => {
    fixture.verificationRequired = true;
    const events = await readEvents(command);
    expect(events.map(event => event.type)).toEqual(['session.bound', 'message.accepted', 'run.failed']);
    expect(events.at(-1)).toMatchObject({ error: { code: 'ANTIGRAVITY_VERIFICATION_REQUIRED', stage: 'authorization' } });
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
});
