// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import type { ExistingThreadConnectionStatus } from '../../src/shared/agentProtocol';
import { createExistingThreadService } from '../../src/main/runtime/ExistingThreadService';
import { ExistingThreadWatchRegistry } from '../../src/main/runtime/ExistingThreadWatchRegistry';

const connection = { serviceUrl: 'https://host.example.invalid', credentialRef: 'fixture', threadId: 'thread-A', workspaceRoot: '/project' };
const request = { partnerId: 'partner', connection };

function fixture() {
  vi.useFakeTimers();
  const registry = new ExistingThreadWatchRegistry<ExistingThreadConnectionStatus>();
  const changed = vi.fn();
  const service = createExistingThreadService({
    existingThreadWatches: registry, sendExistingThreadChanged: changed,
    credentials: { get: async () => 'synthetic' }, bridgeCursors: { get: async () => '100', set: vi.fn() },
    messageAttachments: { prepareSend: vi.fn() }, protectedRoots: [], hydrateManagedRuntimeProfile: vi.fn(),
    runCoordinator: { runIdempotent: vi.fn() }, runtimeFactory: { getExisting: vi.fn() }, startRun: vi.fn(), onReply: vi.fn(),
  });
  const host = { thread: 'thread-A', auth: 200, session: 200 };
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: URL) => {
    calls.push(input.pathname);
    if (input.pathname === '/api/auth') return new Response('{}', {
      status: host.auth, headers: { 'Set-Cookie': 'cyberboss_web_session=synthetic; Secure' },
    });
    if (input.pathname === '/api/session') return Response.json({ threadId: host.thread, workspaceRoot: '/project' }, { status: host.session });
    if (input.pathname === '/api/events') return new Response(new ReadableStream<Uint8Array>({
      start(controller) { streams.push(controller); },
    }));
    throw new Error('Unexpected request');
  });
  function push(event: string, data: object) {
    streams.at(-1)!.enqueue(new TextEncoder().encode(`id: 1\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  }
  return { registry, service, changed, host, calls, streams, push };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('recovers a single watch when the host starts late, including a failed session snapshot', async () => {
  const { service, host, registry, changed, streams, calls } = fixture();
  host.auth = 502;
  const ready = Promise.all([service.watch(request), service.watch(request)]);
  await vi.advanceTimersByTimeAsync(1999);
  expect(calls).toEqual(['/api/auth']);
  host.auth = 200;
  host.session = 503;
  await vi.advanceTimersByTimeAsync(4000);
  expect(streams).toHaveLength(1);
  expect(changed).not.toHaveBeenCalled();
  host.thread = 'thread-B';
  host.session = 200;
  await vi.advanceTimersByTimeAsync(1);
  expect((await ready).map(status => status.threadId)).toEqual(['thread-B', 'thread-B']);
  expect(registry.size).toBe(1);
  expect(changed).toHaveBeenCalledExactlyOnceWith('partner', expect.objectContaining({ threadId: 'thread-B', previousThreadId: 'thread-A' }));
  const before = calls.slice();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(calls).toEqual(before);
  registry.clear();
});

it('recovers a missed switch on reconnect and ignores stale replay without dropping reused IDs', async () => {
  const { service, host, registry, changed, streams, calls, push } = fixture();
  await service.watch(request);
  push('chat', { role: 'assistant', text: 'sample' });
  await vi.advanceTimersByTimeAsync(0);
  expect(calls.filter(path => path === '/api/session')).toHaveLength(1);
  streams[0].close();
  host.thread = 'thread-B';
  await vi.advanceTimersByTimeAsync(2000);
  expect(streams).toHaveLength(2);
  expect(changed).toHaveBeenCalledExactlyOnceWith('partner', expect.objectContaining({ threadId: 'thread-B' }));
  push('thread_changed', { threadId: 'thread-A', workspaceRoot: '/project' });
  await vi.advanceTimersByTimeAsync(0);
  expect(changed).toHaveBeenCalledTimes(1);
  host.thread = 'thread-C';
  push('thread_changed', { threadId: 'thread-C', workspaceRoot: '/project' });
  await vi.advanceTimersByTimeAsync(0);
  expect(changed).toHaveBeenLastCalledWith('partner', expect.objectContaining({ previousThreadId: 'thread-B', threadId: 'thread-C' }));
  registry.clear();
});

it('stops retries on removal or invalid credentials', async () => {
  const { service, host, registry, calls } = fixture();
  host.auth = 502;
  const pending = service.watch(request);
  await vi.advanceTimersByTimeAsync(1);
  service.stopWatch(request.partnerId);
  await pending;
  host.auth = 401;
  await expect(service.watch(request)).rejects.toThrow('CYBERBOSS_AUTH_FAILED');
  await vi.advanceTimersByTimeAsync(120_000);
  expect(calls).toEqual(['/api/auth', '/api/auth']);
  expect(registry.size).toBe(0);
});

it('does not apply a late snapshot after the partner connection has been replaced', async () => {
  const { service, host, registry, changed } = fixture();
  const fetcher = globalThis.fetch;
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  let first = true;
  vi.stubGlobal('fetch', (url: URL, init: RequestInit) => {
    if (first && url.pathname === '/api/session') {
      first = false;
      return pending;
    }
    return fetcher(url, init);
  });
  const previous = service.watch(request);
  await vi.advanceTimersByTimeAsync(0);
  expect(first).toBe(false);
  host.thread = 'thread-B';
  await service.watch({ ...request, connection: { ...connection, credentialRef: 'replacement' } });
  finish(Response.json({ threadId: 'stale-thread', workspaceRoot: '/project' }));
  await previous;
  expect(changed).toHaveBeenCalledExactlyOnceWith('partner', expect.objectContaining({ threadId: 'thread-B' }));
  expect(registry.size).toBe(1);
  registry.clear();
});
