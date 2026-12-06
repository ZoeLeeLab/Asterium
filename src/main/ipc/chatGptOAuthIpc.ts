import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { ChatGptOAuthService } from '../oauth/ChatGptOAuthService';

export function registerChatGptOAuthIpc(ipcMain: Pick<IpcMain, 'handle'>, service: ChatGptOAuthService, requireSender: (event: IpcMainInvokeEvent) => BrowserWindow) {
  const accountId = z.string().regex(/^chatgpt-oauth-[a-f0-9-]{36}$/);
  ipcMain.handle(DESKTOP_IPC.chatGptOAuth, async (event, raw: unknown) => {
    requireSender(event);
    const input = z.discriminatedUnion('action', [z.object({ action: z.literal('status') }).strict(), z.object({ action: z.literal('begin'), accountId: accountId.optional() }).strict(),
      z.object({ action: z.literal('cancel') }).strict(), z.object({ action: z.literal('manageUsage') }).strict(), z.object({ action: z.literal('signOut'), accountId }).strict()]).parse(raw);
    try {
      if (input.action === 'begin') return await service.begin(input.accountId);
      if (input.action === 'cancel') return await service.cancel();
      if (input.action === 'manageUsage') return await service.manageUsage();
      if (input.action === 'signOut') return await service.signOut(input.accountId);
      return await service.status();
    } catch { throw new Error('CHATGPT_OAUTH_OPERATION_FAILED'); }
  });
}
