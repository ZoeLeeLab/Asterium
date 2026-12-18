import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { ConversationWorkspaceRequest } from '../../shared/conversationWorkspace';
import type { ConversationWorkspaceService } from '../conversation/ConversationWorkspaceService';

export function registerConversationWorkspaceIpc(ipcMain: Pick<IpcMain, 'handle'>, service: ConversationWorkspaceService,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow) {
  ipcMain.handle(DESKTOP_IPC.changeConversationWorkspace, (event, value: unknown) => {
    requireSender(event);
    const r = value as Partial<ConversationWorkspaceRequest> | null;
    if (!r || typeof r !== 'object' || ![r.partnerId, r.conversationId, r.cwdGrantId].every(v => typeof v === 'string' && v.length > 0 && v.length <= 512)
      || !Number.isSafeInteger(r.expectedVersion) || r.expectedVersion! < 0) throw new Error('INVALID_CONVERSATION_WORKSPACE');
    return service.change(r as ConversationWorkspaceRequest);
  });
}
