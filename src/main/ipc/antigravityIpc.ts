import { dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { AntigravityInstallation } from '../runtime/AntigravityInstallation';
import type { AntigravityModelListRequest, AntigravityModelCatalog } from '../../shared/antigravityModels';
import { record } from '../adapters/AntigravityAcpClient';

export function registerAntigravityIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  installation: AntigravityInstallation,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
  listModels: (request: AntigravityModelListRequest) => Promise<AntigravityModelCatalog>,
) {
  ipcMain.handle(DESKTOP_IPC.listAntigravityModels, (event, value: unknown) => {
    requireSender(event);
    const request = record(value);
    if (!request || typeof request.partnerId !== 'string' || !request.partnerId.trim() || request.partnerId.length > 512) {
      throw new Error('INVALID_ANTIGRAVITY_MODEL_REQUEST');
    }
    return listModels({ partnerId: request.partnerId });
  });
  ipcMain.handle(DESKTOP_IPC.detectAntigravity, event => {
    requireSender(event);
    return installation.detect();
  });
  ipcMain.handle(DESKTOP_IPC.chooseAntigravity, async event => {
    const window = requireSender(event);
    const current = await installation.executable().catch(() => undefined);
    const result = await dialog.showOpenDialog(window, {
      title: '选择官方 Antigravity CLI',
      ...(current ? { defaultPath: path.dirname(current) } : {}),
      ...(process.platform === 'win32' ? { filters: [{ name: 'Antigravity CLI (agy.exe)', extensions: ['exe'] }] } : {}),
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return undefined;
    return installation.choose(result.filePaths[0]);
  });
}
