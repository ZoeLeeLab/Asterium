import type { BrowserWindow, IpcMain, IpcMainInvokeEvent, WebContents } from 'electron';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { PermissionMode } from '../../shared/agentProtocol';
import type { NativeSessionDiscovery } from '../../shared/nativeSessionImport';
import type { NativeSessionImportService } from '../conversation/NativeSessionImportService';

export function registerNativeConversationImportIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  imports: NativeSessionImportService,
  discover: (sender: WebContents, cursor?: string) => Promise<NativeSessionDiscovery>,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  ipcMain.handle(DESKTOP_IPC.discoverAntigravitySessions, (event, cursor: unknown) => {
    requireSender(event);
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 2048)) throw new Error('INVALID_NATIVE_SESSION_CURSOR');
    return discover(event.sender, cursor as string | undefined);
  });
  ipcMain.handle(DESKTOP_IPC.prepareNativeSessionImport, (event, selectionId: unknown) => {
    requireSender(event);
    if (!validId(selectionId)) throw new Error('INVALID_NATIVE_SESSION_SELECTION');
    return imports.prepare(event.sender, selectionId);
  });
  ipcMain.handle(DESKTOP_IPC.confirmNativeSessionImport, (event, value: unknown) => {
    requireSender(event);
    if (!value || typeof value !== 'object') throw new Error('INVALID_NATIVE_SESSION_IMPORT');
    const request = value as Record<string, unknown>;
    if (!validId(request.selectionId) || !validId(request.partnerId)
      || !['read_only', 'manual', 'automatic', 'full'].includes(String(request.permissionMode))) throw new Error('INVALID_NATIVE_SESSION_IMPORT');
    return imports.confirm(event.sender, request.selectionId, request.partnerId, request.permissionMode as PermissionMode);
  });
}

function validId(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 && value.length <= 512; }
