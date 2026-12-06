// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AntigravityTurnStream } from '../../src/main/adapters/AntigravityTurnStream';

afterEach(() => vi.useRealTimers());

describe('Antigravity bounded turn stream', () => {
  it('coalesces thousands of deltas, preserving text and thought order and flushing the tail at completion', async () => {
    vi.useFakeTimers();
    const stream = new AntigravityTurnStream(vi.fn());
    const reading = stream.read();
    for (let i = 0; i < 4000; i++) stream.push('thought', '思');
    for (let i = 0; i < 4000; i++) stream.push('text', '文');
    await vi.advanceTimersByTimeAsync(75);
    expect((await reading).chunks).toEqual([{ kind: 'thought', text: '思'.repeat(4000), truncated: false }, { kind: 'text', text: '文'.repeat(4000), truncated: false }]);
    stream.push('text', '末尾');
    stream.finish({ stopReason: 'end_turn' });
    expect(await stream.read()).toEqual({ chunks: [{ kind: 'text', text: '末尾' }], end: { stopReason: 'end_turn' } });
    expect(vi.getTimerCount()).toBe(0);
    stream.dispose();
  });

  it('caps displayed thoughts with an explicit truncation marker, and fails excessive text instead of silently losing it', async () => {
    const fail = vi.fn(), stream = new AntigravityTurnStream(fail);
    stream.push('thought', 'x'.repeat(210_000));
    stream.finish({ stopReason: 'end_turn' });
    expect((await stream.read()).chunks).toEqual([{ kind: 'thought', text: 'x'.repeat(200_000), truncated: true }]);
    expect(fail).not.toHaveBeenCalled();
    const oversized = new AntigravityTurnStream(fail);
    oversized.push('text', 'x'.repeat(1024 * 1024 + 1));
    expect((await oversized.read()).end).toMatchObject({ error: expect.any(Error) });
    expect(fail).toHaveBeenCalledOnce();
    stream.dispose(); oversized.dispose();
  });

  it('bounds alternating pending segments while the consumer is blocked', async () => {
    const fail = vi.fn(), stream = new AntigravityTurnStream(fail);
    for (let i = 0; i < 2000; i++) stream.push(i % 2 ? 'text' : 'thought', 'x');
    const batch = await stream.read();
    expect(batch.chunks).toHaveLength(0);
    expect(batch.end).toMatchObject({ error: expect.any(Error) });
    expect(fail).toHaveBeenCalledOnce();
    stream.dispose();
  });

  it('drops pending display chunks on cancel, settles only when the official request ends, and clears timers', async () => {
    vi.useFakeTimers();
    const stream = new AntigravityTurnStream(vi.fn());
    const read = stream.read(), settled = vi.fn(); void read.then(settled);
    stream.push('thought', 'pending'); stream.suppress(); stream.push('text', 'late');
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();
    stream.finish({ stopReason: 'cancelled' });
    expect(await read).toEqual({ chunks: [], end: { stopReason: 'cancelled' } });
    stream.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
});
