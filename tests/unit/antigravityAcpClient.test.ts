// @vitest-environment node
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AntigravityAcpClient } from '../../src/main/adapters/AntigravityAcpClient';
import type { PermissionMode } from '../../src/shared/agentProtocol';
import { ANTIGRAVITY_READ_ONLY_DENY } from '../../src/main/adapters/AntigravityPermissionPolicy';

const fixture = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: fixture.spawn }));
afterEach(() => { vi.useRealTimers(); fixture.spawn.mockReset(); });

function connection(native = false, dataDirectory: string | undefined = undefined, mode: PermissionMode = 'manual') {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
  fixture.spawn.mockReturnValue(child);
  const sent: Record<string, unknown>[] = [];
  child.stdin.on('data', data => sent.push(JSON.parse(data.toString())));
  const client = new AntigravityAcpClient('synthetic-agy', '.', dataDirectory, undefined, native, mode);
  const receive = (message: Record<string, unknown>) => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  return { client, child, receive, sent };
}

describe('ACP connection policy and asynchronous requests', () => {
  it('scopes Full and read-only flags to the negotiated conversation while keeping metadata restrictions', () => {
    for (const [native, mode] of [[true, 'full'], [true, 'read_only'], [false, 'full'], [true, 'manual']] as const) {
      const { client } = connection(native, undefined, mode);
      const args = fixture.spawn.mock.calls.at(-1)![1] as string[];
      expect(args.includes('--dangerously-skip-permissions')).toBe(native && mode === 'full');
      const settings = JSON.parse(args[1]);
      expect(settings.useG1Credits).toBe(false);
      if (native && mode === 'read_only') expect(settings.permissions.deny).toEqual(ANTIGRAVITY_READ_ONLY_DENY);
      if (!native) expect(settings.permissions.deny).toContain('read_file(*)');
      if (native && mode === 'manual') expect(settings.permissions).toBeUndefined();
      client.close();
    }
  });
  it('leaves account and personal configuration discovery to the official CLI by default', () => {
    const product = connection(true);
    expect(fixture.spawn.mock.calls[0][1]).not.toContain('--gemini-dir');
    product.client.close();
    const isolatedHarness = connection(true, 'synthetic-independent-test-profile');
    expect(fixture.spawn.mock.calls[1][1]).toContain('--gemini-dir');
    expect(fixture.spawn.mock.calls[1][1]).toContain('synthetic-independent-test-profile');
    isolatedHarness.client.close();
  });
  it('keeps restrictive defaults for metadata and rejects unknown requests on native connections', async () => {
    const metadata = connection();
    expect(fixture.spawn.mock.calls[0][1]).toContain('--include-default-customizations=false');
    expect(fixture.spawn.mock.calls[0][1].join(' ')).toContain('command(*)');
    metadata.receive({ id: 9, method: 'session/request_permission', params: { options: [{ optionId: 'reject', kind: 'reject_once' }] } });
    await vi.waitFor(() => expect(metadata.sent).toContainEqual(expect.objectContaining({ id: 9, result: { outcome: { outcome: 'selected', optionId: 'reject' } } })));
    metadata.client.close();
    const native = connection(true);
    expect(fixture.spawn.mock.calls[1][1].join(' ')).not.toContain('command(*)');
    expect(fixture.spawn.mock.calls[1][1].join(' ')).toContain('"useG1Credits":false');
    native.receive({ id: 'unknown', method: 'fs/write_text_file', params: {} });
    await vi.waitFor(() => expect(native.sent).toContainEqual(expect.objectContaining({ id: 'unknown', error: expect.objectContaining({ code: -32601 }) })));
    native.client.close();
  });

  it('keeps a prompt alive beyond two minutes while an approval waits, and drops late allow after disconnect', async () => {
    vi.useFakeTimers();
    const { client, receive, sent } = connection(true);
    let answer!: (value: Record<string, unknown>) => void;
    client.onRequest = () => new Promise(resolve => { answer = resolve; });
    const prompt = client.request('session/prompt', {}, 0);
    const rejected = expect(prompt).rejects.toThrow('ANTIGRAVITY_ACP_CLOSED');
    receive({ id: 'permission', method: 'session/request_permission', params: {} });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(client.closed).toBe(false);
    expect(sent).toHaveLength(1);
    client.close();
    answer({ outcome: { outcome: 'selected', optionId: 'allow' } });
    await vi.advanceTimersByTimeAsync(0);
    await rejected;
    expect(sent).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('still bounds a stalled initialize independently from long prompts', async () => {
    vi.useFakeTimers();
    const { client } = connection();
    const result = expect(client.request('initialize', {})).rejects.toThrow('ANTIGRAVITY_ACP_TIMEOUT');
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
    expect(client.closed).toBe(true);
  });

  it('does not approve a repeated provider request id after the first response', async () => {
    const { client, receive, sent } = connection(true);
    client.onRequest = vi.fn(async () => ({ outcome: { outcome: 'selected', optionId: 'original' } }));
    const request = { id: 'native-request', method: 'session/request_permission', params: {} };
    receive(request);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    receive(request);
    expect(client.closed).toBe(true);
    expect(client.onRequest).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
  });
});
