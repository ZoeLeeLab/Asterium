// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { registerQQIpc } from '../../src/main/ipc/qqIpc';
import { DESKTOP_IPC } from '../../src/shared/desktopIpc';
it('registers distinct handlers, validates the sender first and sanitizes invalid inputs or provider errors', async () => {
  const handlers = new Map<string, (...v: any[]) => Promise<any>>();
  const service = {
    get: vi.fn(async () => {
      throw Error('synthetic-private-token');
    }),
    save: vi.fn(),
    action: vi.fn(),
    pair: vi.fn(),
    jobAction: vi.fn(),
  };
  const requireSender = vi.fn((e) => {
    if (!e.trusted) throw Error('UNTRUSTED');
    return {} as any;
  });
  registerQQIpc(
    {
      handle: (channel, handler) => {
        expect(handlers.has(channel)).toBe(false);
        handlers.set(channel, handler);
      },
    },
    service as any,
    requireSender,
  );
  expect(handlers.size).toBe(5);
  await expect(handlers.get(DESKTOP_IPC.qqGet)!({})).rejects.toThrow(
    'UNTRUSTED',
  );
  expect(service.get).not.toHaveBeenCalled();
  await expect(
    handlers.get(DESKTOP_IPC.qqSave)!(
      { trusted: true },
      { secret: 'synthetic-private-token' },
    ),
  ).rejects.not.toThrow('synthetic-private-token');
  expect(service.save).not.toHaveBeenCalled();
  await expect(
    handlers.get(DESKTOP_IPC.qqGet)!({ trusted: true }),
  ).rejects.not.toThrow('synthetic-private-token');
});
