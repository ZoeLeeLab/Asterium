import { expect, it, vi } from 'vitest';
import type { AntigravityAcpClient } from '../../src/main/adapters/AntigravityAcpClient';
import { AntigravityPromptTurn } from '../../src/main/adapters/AntigravityPromptTurn';

function setup() {
  const pending: Array<{ resolve(value: Record<string, unknown>): void; reject(error: Error): void }> = [];
  const request = vi.fn(() => new Promise<Record<string, unknown>>((resolve, reject) => pending.push({ resolve, reject })));
  const finish = vi.fn();
  const turn = new AntigravityPromptTurn({ request, closed: false } as unknown as AntigravityAcpClient, 'fixture-session', finish);
  turn.start([{ type: 'text', text: 'Original prompt' }]);
  return { pending, request, finish, turn };
}

it('keeps the same run open when the original prompt ends before its steering response', async () => {
  const { pending, request, finish, turn } = setup();
  const applied = vi.fn();
  const steering = turn.steer('fixture-guidance', 'New direction', applied);
  expect(turn.steer('fixture-guidance', 'New direction', applied)).toBe(steering);
  expect(request).toHaveBeenLastCalledWith('session/prompt', { sessionId: 'fixture-session', prompt: [{ type: 'text', text: 'New direction' }] }, 0);
  pending[0].resolve({ stopReason: 'end_turn' }); await Promise.resolve();
  expect(finish).not.toHaveBeenCalled(); expect(applied).not.toHaveBeenCalled();
  pending[1].resolve({ stopReason: 'end_turn' }); await steering;
  expect(applied).toHaveBeenCalledOnce(); expect(finish).toHaveBeenCalledExactlyOnceWith({ stopReason: 'end_turn' });
  await expect(turn.steer('too-late', 'Late', applied)).rejects.toThrow('NOT_AVAILABLE');
  expect(request).toHaveBeenCalledTimes(2);
});

it('does not resend rejected steering or terminate a still-running original prompt', async () => {
  const { pending, request, finish, turn } = setup();
  const applied = vi.fn(), steering = turn.steer('fixture-guidance', 'New direction', applied);
  const rejected = expect(steering).rejects.toThrow('native rejection');
  pending[1].reject(new Error('native rejection')); await rejected;
  expect(finish).not.toHaveBeenCalled(); expect(applied).not.toHaveBeenCalled();
  await expect(turn.steer('fixture-guidance', 'Changed text', applied)).rejects.toThrow('NOT_AVAILABLE');
  pending[0].resolve({ stopReason: 'end_turn' }); await Promise.resolve();
  expect(finish).toHaveBeenCalledExactlyOnceWith({ stopReason: 'end_turn' });
  expect(request).toHaveBeenCalledTimes(2);
});

it('closes steering on cancellation without reporting an applied message', async () => {
  const { pending, finish, turn } = setup();
  const applied = vi.fn(), steering = turn.steer('fixture-guidance', 'New direction', applied);
  const rejected = expect(steering).rejects.toThrow('NOT_AVAILABLE');
  turn.close(); pending[0].resolve({ stopReason: 'cancelled' }); pending[1].resolve({ stopReason: 'cancelled' });
  await rejected;
  expect(applied).not.toHaveBeenCalled(); expect(finish).toHaveBeenCalledExactlyOnceWith({ stopReason: 'cancelled' });
});
