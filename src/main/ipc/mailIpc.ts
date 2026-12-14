import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { DESKTOP_IPC as AGENT_IPC } from '../../shared/desktopIpc';
import {
  mailAccountInputSchema,
  mailBriefingInputSchema,
  mailReadSchema,
  mailSearchSchema,
  mailSetupInputSchema,
} from '../../shared/mail';
import type { MailService } from '../mail/MailService';
import { mailPublicError } from '../mail/mailErrors';
const idSchema = z.string().min(1).max(256);
export function registerMailIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  mail: MailService,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  const call = async <T>(event: IpcMainInvokeEvent, action: () => Promise<T>) => {
    requireSender(event);
    try {
      return await action();
    } catch (e) {
      throw mailPublicError(e);
    }
  };
  ipcMain.handle(AGENT_IPC.mailGet, (event) => call(event, () => mail.get()));
  ipcMain.handle(AGENT_IPC.mailSaveSetup, (event, input: unknown) =>
    call(event, () => mail.saveSetup(mailSetupInputSchema.parse(input))),
  );
  ipcMain.handle(AGENT_IPC.mailSaveAccount, (event, input: unknown) =>
    call(event, () => mail.saveAccount(mailAccountInputSchema.parse(input))),
  );
  ipcMain.handle(AGENT_IPC.mailTestAccount, (event, input: unknown) =>
    call(event, () => mail.testAccount(mailAccountInputSchema.parse(input))),
  );
  ipcMain.handle(AGENT_IPC.mailRemoveAccount, (event, id: unknown) =>
    call(event, () => mail.removeAccount(idSchema.parse(id))),
  );
  ipcMain.handle(AGENT_IPC.mailResyncAccount, (event, id: unknown) =>
    call(event, () => mail.resyncAccount(idSchema.parse(id))),
  );
  ipcMain.handle(AGENT_IPC.mailSaveBriefing, (event, input: unknown) =>
    call(event, () => mail.saveBriefing(mailBriefingInputSchema.parse(input))),
  );
  ipcMain.handle(AGENT_IPC.mailRemoveBriefing, (event, id: unknown) =>
    call(event, () => mail.removeBriefing(idSchema.parse(id))),
  );
  ipcMain.handle(AGENT_IPC.mailCheckNow, (event, id: unknown) => call(event, () => mail.checkNow(idSchema.parse(id))));
  ipcMain.handle(AGENT_IPC.mailControlJob, (event, id: unknown, action: unknown) =>
    call(event, () =>
      mail.controlJob(idSchema.parse(id), z.enum(['retry', 'cancel', 'resolve', 'restore']).parse(action)),
    ),
  );
  ipcMain.handle(AGENT_IPC.mailSearch, (event, input: unknown) =>
    call(event, () => mail.access.search(mailSearchSchema.parse(input))),
  );
  ipcMain.handle(AGENT_IPC.mailRead, (event, input: unknown) =>
    call(event, () => mail.access.read(mailReadSchema.parse(input))),
  );
}
