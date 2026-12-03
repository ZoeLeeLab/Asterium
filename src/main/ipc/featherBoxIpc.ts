import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC as AGENT_IPC } from '../../shared/desktopIpc';
import { featherBoxCategorization, featherBoxEntryRemoval, featherBoxNoteUpdate, featherBoxSave } from '../../shared/featherBox';
import type { FeatherBoxStore } from '../featherBox/FeatherBoxStore';

export function registerFeatherBoxIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  store: FeatherBoxStore,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  ipcMain.handle(AGENT_IPC.featherBoxList, event => {
    requireSender(event);
    return store.list();
  });
  ipcMain.handle(AGENT_IPC.featherBoxAdd, (event, value: unknown) => {
    requireSender(event);
    return store.add(featherBoxSave.parse(value));
  });
  ipcMain.handle(AGENT_IPC.featherBoxCategorize, (event, value: unknown) => {
    requireSender(event);
    return store.categorize(featherBoxCategorization.parse(value));
  });
  ipcMain.handle(AGENT_IPC.featherBoxUpdateNote, (event, value: unknown) => {
    requireSender(event);
    return store.updateNote(featherBoxNoteUpdate.parse(value));
  });
  ipcMain.handle(AGENT_IPC.featherBoxRemoveEntry, (event, value: unknown) => {
    requireSender(event);
    return store.removeEntry(featherBoxEntryRemoval.parse(value));
  });
}
