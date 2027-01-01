import { dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import { CreationAccess } from '../creation/CreationAccess';
import type { SingleChatHistoryStore } from '../conversation/SingleChatHistoryStore';
import type { ConversationWorkspaceService } from '../conversation/ConversationWorkspaceService';

const prompts = {
  get: '卡片想访问这个公开网址，网址中的内容会发送给网站',
  readText: '卡片想读取这个文本文件', readImage: '卡片想查看这张图片',
  list: '卡片想查看这个目录的文件名', writeText: '卡片想写入这个文件。若文件已存在，将替换原内容',
};

export function registerCreationIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
  history: Pick<SingleChatHistoryStore, 'readMetadata' | 'readProjection'>,
  workspaces: Pick<ConversationWorkspaceService, 'snapshot'>,
  protectedRoots: string[],
  available: (partnerId: string) => boolean,
) {
  const access = new CreationAccess(async ({ conversationId, partnerId }) => {
    const chat = await history.readMetadata(conversationId);
    if (!chat || chat.partnerId !== partnerId || chat.isArchived || chat.isDisabled || chat.nativeThreadState === 'deleted' || !available(partnerId)) throw Error();
    // Older conversations can inherit their mode. Resolve it without loading any message bodies.
    const permissionMode = chat.permissionMode
      ?? (await history.readProjection(conversationId, undefined, { metadataOnly: true }))?.profile.partners
        .find(partner => partner.id === partnerId)?.defaultPermissionMode
      ?? 'read_only';
    const workspace = await workspaces.snapshot(partnerId, conversationId, permissionMode, chat.partnerRootGrantId);
    return {
      permissionMode, planMode: chat.planMode ?? 'default', protectedRoots,
      primaryDirectory: workspace.cwd, roots: workspace.workspaceFolders,
      binding: JSON.stringify([chat.sessionId, workspace.workspaceVersion, 'conversationWorkspaceVersion' in workspace ? workspace.conversationWorkspaceVersion : undefined]),
    };
  });
  ipcMain.handle(DESKTOP_IPC.creationRequest, async (event, owner: unknown, input: unknown) => {
    const window = requireSender(event);
    if (!event.senderFrame || event.senderFrame !== window.webContents.mainFrame || !window.isFocused()) throw Error('INVALID_IPC_SENDER');
    try {
      return await access.request(owner, input, async (action, destination) => {
        const { response } = await dialog.showMessageBox(window, {
          type: 'question', title: '星丛 · 伙伴创作', message: prompts[action], detail: destination,
          buttons: ['取消', '允许一次'], defaultId: 0, cancelId: 0, noLink: true,
        });
        return response === 1 && !window.isDestroyed() && event.senderFrame === window.webContents.mainFrame;
      });
    } catch { throw new Error('CREATION_ACCESS_DENIED'); }
  });
}
