import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import {
  qqAccountActionSchema,
  qqInputSchema,
  qqJobActionSchema,
} from '../../shared/qq';
import type { QQService } from '../qq/QQService';
import { qqPublicError } from '../qq/qqErrors';

export function registerQQIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: QQService,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  const call = async <T>(
    event: IpcMainInvokeEvent,
    action: () => Promise<T>,
  ) => {
    requireSender(event);
    try {
      return await action();
    } catch (error) {
      // Keep the public failure chain sanitized; provider errors can carry credentials.
      throw qqPublicError(error);
    }
  };
  ipcMain.handle(DESKTOP_IPC.qqGet, (e) => call(e, () => service.get()));
  ipcMain.handle(DESKTOP_IPC.qqSave, (e, v: unknown) =>
    call(e, () => service.save(qqInputSchema.parse(v))),
  );
  ipcMain.handle(DESKTOP_IPC.qqAccountAction, (e, v: unknown) =>
    call(e, () => service.action(qqAccountActionSchema.parse(v))),
  );
  ipcMain.handle(DESKTOP_IPC.qqPair, (e, v: unknown) =>
    call(e, () => service.pair(z.string().min(1).max(256).parse(v))),
  );
  ipcMain.handle(DESKTOP_IPC.qqJobAction, (e, v: unknown) =>
    call(e, () => service.jobAction(qqJobActionSchema.parse(v))),
  );
}
