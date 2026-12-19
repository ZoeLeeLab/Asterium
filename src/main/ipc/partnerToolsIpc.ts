import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { ExternalPartnerPairingService } from '../runtime/ExternalPartnerPairingService';

export function registerPartnerToolsIpc(ipcMain: Pick<IpcMain, 'handle'>, service: ExternalPartnerPairingService,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow) {
  const guarded = (action: (id: string) => Promise<unknown>) => async (event: IpcMainInvokeEvent, id: unknown) => {
    requireSender(event);
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) throw new Error('PARTNER_TOOLS_PARTNER_REQUIRED');
    return action(id);
  };
  ipcMain.handle(DESKTOP_IPC.partnerToolsStatus, guarded(id => service.status(id)));
  ipcMain.handle(DESKTOP_IPC.partnerToolsGroupBridge, async (event, id: unknown, connectionId: unknown, action: unknown) => {
    requireSender(event);
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || typeof connectionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(connectionId) || action !== undefined && action !== 'reconnect') throw new Error('PARTNER_TOOLS_INVALID_INPUT');
    return service.groupBridge(id, connectionId, action);
  });
  ipcMain.handle(DESKTOP_IPC.partnerToolsPair, guarded(id => service.pair(id)));
  ipcMain.handle(DESKTOP_IPC.partnerToolsDisconnect, guarded(id => service.disconnect(id)));
}
