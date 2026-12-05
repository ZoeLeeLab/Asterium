import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { assertAgentCommand } from '../../shared/agentProtocolValidation';
import { DESKTOP_IPC } from '../../shared/desktopIpc';
import type { createExternalThreadService } from '../runtime/ExternalThreadService';

const site = z.object({ provider: z.enum(['rikkahub', 'operit']), serviceUrl: z.string().max(2_048), credentialRef: z.string().min(1).max(200) }).strict();
const connection = site.extend({ threadId: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/) });

export function registerExternalThreadIpc(ipcMain: Pick<IpcMain, 'handle'>, service: ReturnType<typeof createExternalThreadService>, requireSender: (event: IpcMainInvokeEvent) => BrowserWindow) {
  ipcMain.handle(DESKTOP_IPC.externalThreadList, (event, value: unknown) => {
    requireSender(event);
    return service.list(site.parse(value));
  });
  ipcMain.handle(DESKTOP_IPC.externalThreadRead, (event, value: unknown) => {
    requireSender(event);
    return service.read(connection.parse(value));
  });
  ipcMain.handle(DESKTOP_IPC.externalThreadSend, (event, value: unknown, command: unknown) => {
    requireSender(event);
    assertAgentCommand(command);
    if (command.type !== 'message.send' || command.connectionSource !== 'existing_thread') throw new Error('EXTERNAL_THREAD_INVALID_COMMAND');
    return service.send(connection.parse(value), command);
  });
}
