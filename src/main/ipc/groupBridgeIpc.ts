import { clipboard, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import { groupBridgeConfigurationSchema } from '../../shared/groupBridge';
import type { GroupBridgeHost } from '../studio/GroupBridgeHost';

const id = z.string().uuid();
const rooms = z.array(z.string().min(1).max(200)).max(64);
export function registerGroupBridgeIpc(ipcMain: Pick<IpcMain, 'handle'>, host: GroupBridgeHost, startup: Promise<unknown>, requireSender: (event: IpcMainInvokeEvent) => BrowserWindow) {
  const guarded = (action: (...args: unknown[]) => Promise<unknown>) => async (event: IpcMainInvokeEvent, ...args: unknown[]) => { requireSender(event); await startup; return action(...args); };
  ipcMain.handle(DESKTOP_IPC.groupBridgeStatus, guarded(() => host.status()));
  ipcMain.handle(DESKTOP_IPC.groupBridgeConnectionState, guarded((roomId, partnerId) => host.service.connectionState(z.string().min(1).max(200).parse(roomId), z.string().min(1).max(200).parse(partnerId))));
  ipcMain.handle(DESKTOP_IPC.groupBridgeConfigure, guarded(value => host.configure(groupBridgeConfigurationSchema.parse(value))));
  ipcMain.handle(DESKTOP_IPC.groupBridgeCreate, guarded((partnerId, roomIds) => host.service.create(z.string().min(1).max(200).parse(partnerId), rooms.parse(roomIds))));
  ipcMain.handle(DESKTOP_IPC.groupBridgeUpdate, guarded(async (connectionId, roomIds, enabled) => { await host.service.update(id.parse(connectionId), rooms.parse(roomIds), z.boolean().parse(enabled)); return host.status(); }));
  ipcMain.handle(DESKTOP_IPC.groupBridgeResetKey, guarded(connectionId => host.service.resetKey(id.parse(connectionId))));
  ipcMain.handle(DESKTOP_IPC.groupBridgeRevoke, guarded(async connectionId => { await host.service.revoke(id.parse(connectionId)); return host.status(); }));
  ipcMain.handle(DESKTOP_IPC.groupBridgeCopy, guarded(async value => { clipboard.writeText(z.string().min(1).max(8192).parse(value)); }));
}
