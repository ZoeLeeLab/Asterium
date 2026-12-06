import { expect, it, vi } from 'vitest';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { registerChatGptOAuthIpc } from '../../src/main/ipc/chatGptOAuthIpc';
import type { ChatGptOAuthService } from '../../src/main/oauth/ChatGptOAuthService';

it('requires the main-window sender and only accepts predefined account operations', async () => {
  let handler!: (event: IpcMainInvokeEvent, raw: unknown) => Promise<unknown>;
  const status = vi.fn(async () => ({ accounts: [], phase: 'idle' })), begin = vi.fn(async () => { throw new Error('sensitive-fixture-internal-error'); });
  const requireSender = vi.fn((event: IpcMainInvokeEvent) => { if (!event.sender) throw new Error('SENDER_REJECTED'); return {} as BrowserWindow; });
  registerChatGptOAuthIpc({ handle: (_channel, fn) => { handler = fn as typeof handler; } } as Pick<IpcMain, 'handle'>, { status, begin } as unknown as ChatGptOAuthService, requireSender);
  const event = { sender: {} } as IpcMainInvokeEvent;
  await expect(handler({} as IpcMainInvokeEvent, { action: 'status' })).rejects.toThrow('SENDER_REJECTED');
  expect(status).not.toHaveBeenCalled();
  await expect(handler(event, { action: 'begin', accountId: 'other-ref' })).rejects.toThrow();
  await expect(handler(event, { action: 'status', redirectUri: 'https://fixture.invalid' })).rejects.toThrow();
  await expect(handler(event, { action: 'begin' })).rejects.toThrow('CHATGPT_OAUTH_OPERATION_FAILED');
  await expect(handler(event, { action: 'status' })).resolves.toMatchObject({ accounts: [] });
});
