import os from 'node:os';
import path from 'node:path';
import { dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC as AGENT_IPC } from '../../shared/desktopIpc';
import { readClaudeSessionFile } from '../adapters/claudeSessionFile';
import type { NativeThreadBindingStore } from '../studio/NativeThreadBindingStore';

interface ClaudeSessionImportIpcDependencies {
  nativeBindings: Pick<NativeThreadBindingStore, 'isBoundNativeThread'>;
  imports: import('../conversation/NativeSessionImportService').NativeSessionImportService;
}

export function registerClaudeSessionImportIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  { nativeBindings, imports }: ClaudeSessionImportIpcDependencies,
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  ipcMain.handle(AGENT_IPC.importClaudeSession, async (event) => {
    const window = requireSender(event);
    const result = await dialog.showOpenDialog(window, {
      title: '选择要导入的 Claude Code 会话文件',
      buttonLabel: '导入此会话',
      defaultPath: path.join(os.homedir(), '.claude', 'projects'),
      properties: ['openFile'],
      filters: [{ name: 'Claude Code session', extensions: ['jsonl'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const imported = await readClaudeSessionFile(result.filePaths[0]);
    if (await nativeBindings.isBoundNativeThread(imported.sessionId)) throw new Error('NATIVE_THREAD_ALREADY_BOUND');
    const selectionId = imports.select(event.sender, { adapterType: 'claude_code', sessionId: imported.sessionId,
      title: '导入的 Claude Code 会话', cwd: imported.workingDirectory, sessionFilePath: imported.sessionFilePath,
      verify: async () => {
        const current = await readClaudeSessionFile(imported.sessionFilePath);
        if (current.sessionId !== imported.sessionId || current.workingDirectory !== imported.workingDirectory) throw new Error('原会话目录已变化，请重新选择。');
      } });
    const preview = await imports.prepare(event.sender, selectionId);
    return { selectionId, sessionId: imported.sessionId, sessionFilePath: imported.sessionFilePath, workspaceGrant: preview.workspaceGrant };
  });
}
