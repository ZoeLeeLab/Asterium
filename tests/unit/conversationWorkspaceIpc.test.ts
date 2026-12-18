// @vitest-environment node
import { expect, it, vi } from 'vitest';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { registerConversationWorkspaceIpc } from '../../src/main/ipc/conversationWorkspaceIpc';
import { DESKTOP_IPC } from '../../src/shared/desktopIpc';

it('registers one validated directory-change handler and rejects an untrusted sender first', async () => {
  const handle = vi.fn(), change = vi.fn(async request => request);
  registerConversationWorkspaceIpc({ handle } as unknown as Pick<IpcMain, 'handle'>, { change } as never, event => {
    if (!event.sender) throw new Error('SENDER_DENIED'); return {} as BrowserWindow;
  });
  expect(handle).toHaveBeenCalledOnce(); expect(handle.mock.calls[0][0]).toBe(DESKTOP_IPC.changeConversationWorkspace);
  const invoke = handle.mock.calls[0][1], event = { sender: {} } as IpcMainInvokeEvent;
  expect(() => invoke({} as IpcMainInvokeEvent, null)).toThrow('SENDER_DENIED');
  const request = { partnerId: 'fixture-partner', conversationId: 'fixture-chat', cwdGrantId: 'fixture-grant', expectedVersion: 0 };
  for (const value of [null, [], {}, { ...request, expectedVersion: -1 }, { ...request, expectedVersion: 0.5 }, { ...request, cwdGrantId: 4 }]) expect(() => invoke(event, value)).toThrow('INVALID_CONVERSATION_WORKSPACE');
  expect(change).not.toHaveBeenCalled(); await invoke(event, request); expect(change).toHaveBeenCalledExactlyOnceWith(request);
});
