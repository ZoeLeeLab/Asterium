// @vitest-environment node
import { expect, it, vi } from 'vitest';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { registerAntigravityIpc } from '../../src/main/ipc/antigravityIpc';
import type { AntigravityInstallation } from '../../src/main/runtime/AntigravityInstallation';
import { DESKTOP_IPC } from '../../src/shared/desktopIpc';

it('checks the sender and bounded partner ID, and forwards no renderer path or executable', async () => {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, value?: unknown) => unknown>();
  const ipc = { handle: (channel: string, handler: (event: IpcMainInvokeEvent, value?: unknown) => unknown) => {
    if (handlers.has(channel)) throw new Error('DUPLICATE');
    handlers.set(channel, handler);
  } } as Pick<IpcMain, 'handle'>;
  const list = vi.fn(async () => ({ models: [] }));
  registerAntigravityIpc(ipc, {} as AntigravityInstallation, event => {
    if (!event.sender) throw new Error('SENDER_REJECTED');
    return {} as BrowserWindow;
  }, list);
  const query = handlers.get(DESKTOP_IPC.listAntigravityModels)!;
  const sender = { sender: {} } as IpcMainInvokeEvent;
  expect(() => query({} as IpcMainInvokeEvent, { partnerId: 'fixture' })).toThrow('SENDER_REJECTED');
  for (const raw of [undefined, [], { partnerId: '' }, { partnerId: 'x'.repeat(513) }]) expect(() => query(sender, raw)).toThrow('INVALID_ANTIGRAVITY_MODEL_REQUEST');
  expect(list).not.toHaveBeenCalled();
  await expect(query(sender, { partnerId: 'fixture-local', cwd: 'untrusted', executable: 'untrusted' })).resolves.toEqual({ models: [] });
  expect(list).toHaveBeenCalledWith({ partnerId: 'fixture-local' });
});
