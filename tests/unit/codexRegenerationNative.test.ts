// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { forkCodexForRegeneration } from '../../src/main/adapters/CodexRegenerationNative';
import type { CodexAppServerTransport } from '../../src/main/adapters/codexAppServerProtocol';

function turn(id: string, text = id) { return { id, status: 'completed', items: [{ id: 'user-' + id, type: 'userMessage', content: [{ type: 'text', text, text_elements: [] }] }] }; }
function fixture(options: { first?: boolean; legacy?: boolean; rejectBefore?: boolean; badBoundary?: boolean } = {}) {
  const target = turn('fixture-current', '[引用内容 · 合成引用]\n旧引用\n\n[用户本轮消息]\n原问题\n\n[用户附件 · 不可变历史快照]\nfixture.pdf');
  target.items[0].content.push({ type: 'image', url: 'https://fixture.example.test/image.png' } as never);
  let trimmed = false;
  const request = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    if (options.legacy && method === 'thread/turns/list') throw Error('unknown method');
    if (method === 'thread/turns/list' || method === 'thread/read') {
      const data = params?.threadId === 'fixture-source' ? [target, ...(options.first ? [] : [turn('fixture-before')])]
        : options.badBoundary ? [target] : options.first ? trimmed ? [] : [target] : [turn('fixture-before')];
      return method === 'thread/read' ? { thread: { id: params?.threadId, turns: [...data].reverse() } } : { data };
    }
    if (method === 'thread/fork') {
      if (params?.beforeTurnId && options.rejectBefore) throw Error('unsupported beforeTurnId');
      if (params?.beforeTurnId && !options.legacy) trimmed = true;
      return { thread: { id: 'fixture-fork' } };
    }
    if (method === 'thread/rollback') { trimmed = true; return {}; }
    throw Error('Unexpected RPC: ' + method);
  });
  const close = vi.fn(async () => {}), create = () => ({ start: async () => {}, request, close }) as unknown as CodexAppServerTransport;
  const run = (replacementText?: string, turnId = 'fixture-current') => forkCodexForRegeneration({ executable: 'fixture-cli', cwd: 'K:\\fixture', workspaceRoots: ['K:\\fixture'], threadId: 'fixture-source', turnId, replacementText }, create);
  return { request, close, run, target };
}

it.each([false, true])('uses native history and preserves original images, quotes and file context (legacy=%s)', async legacy => {
  const f = fixture({ legacy });
  const result = await f.run();
  expect(result).toEqual({ threadId: 'fixture-fork', input: f.target.items[0].content });
  expect(f.request).toHaveBeenCalledWith('thread/fork', expect.objectContaining({ threadId: 'fixture-source', lastTurnId: 'fixture-before', cwd: 'K:\\fixture' }));
  expect(f.request.mock.calls.some(([name]) => name === 'turn/start' || name === 'thread/start')).toBe(false);
  expect(f.close).toHaveBeenCalledTimes(1);
});

it('edits the human text while retaining native image and attachment references', async () => {
  const f = fixture(), result = await f.run('新问题');
  expect(result.input[0].text).toBe('[引用内容 · 合成引用]\n旧引用\n\n[用户本轮消息]\n新问题\n\n[用户附件 · 不可变历史快照]\nfixture.pdf');
  expect(result.input[1]).toMatchObject({ type: 'image', url: 'https://fixture.example.test/image.png' });
});

it('forks directly before the first turn on a capable native server', async () => {
  const f = fixture({ first: true });
  expect((await f.run()).threadId).toBe('fixture-fork');
  expect(f.request).toHaveBeenCalledWith('thread/fork', expect.objectContaining({ threadId: 'fixture-source', beforeTurnId: 'fixture-current' }));
  expect(f.request.mock.calls.some(([name]) => /revert|rollback/.test(name))).toBe(false);
});

it.each([false, true])('falls back when the older server ignores/rejects beforeTurnId, trimming only the new fork (reject=%s)', async rejectBefore => {
  const f = fixture({ first: true, legacy: true, rejectBefore });
  expect((await f.run()).threadId).toBe('fixture-fork');
  expect(f.request).toHaveBeenCalledWith('thread/rollback', { threadId: 'fixture-fork', numTurns: 1 });
  expect(f.request.mock.calls.filter(([name]) => /revert|rollback/.test(name)).every(([, params]) => params?.threadId !== 'fixture-source')).toBe(true);
});

it('rejects a stale displayed turn before forking and refuses an unconfirmed native boundary', async () => {
  const stale = fixture(); await expect(stale.run(undefined, 'old-turn')).rejects.toThrow('TURN_CHANGED');
  expect(stale.request.mock.calls.some(([name]) => name === 'thread/fork')).toBe(false);
  await expect(fixture({ badBoundary: true }).run()).rejects.toThrow('BOUNDARY_UNCONFIRMED');
});
