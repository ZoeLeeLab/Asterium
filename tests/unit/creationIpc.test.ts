// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { registerCreationIpc } from '../../src/main/ipc/creationIpc';
import { DESKTOP_IPC } from '../../src/shared/desktopIpc';
import { testRm } from '../helpers/autoTest.mjs';

vi.mock('electron', () => ({ dialog: { showMessageBox: vi.fn() } }));

it('limits web creations to the owning chat and rechecks the inherited permission after approval', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'creation-ipc-'));
  try {
    const handle = vi.fn<IpcMain['handle']>();
    const owner = { conversationId:'chat',partnerId:'synthetic' };
    const chat = { id:owner.conversationId,partnerId:owner.partnerId,isArchived:false };
    const partner = {id:owner.partnerId,defaultPermissionMode:'read_only'};
    const history = { readMetadata:async()=>chat, readProjection:async()=>({profile:{partners:[partner]}}) };
    const mainFrame = {};
    const desktop = { webContents:{mainFrame}, isFocused:()=>true,isDestroyed:()=>false };
    const workspaces = { snapshot:async()=>({cwd:root,workspaceFolders:[root],workspaceVersion:1}) };
    registerCreationIpc({handle},()=>desktop as unknown as BrowserWindow,
      history as unknown as Parameters<typeof registerCreationIpc>[2],
      workspaces as unknown as Parameters<typeof registerCreationIpc>[3],[],()=>true);
    expect(handle).toHaveBeenCalledTimes(1);
    const [channel, request] = handle.mock.calls[0];
    expect(channel).toBe(DESKTOP_IPC.creationRequest);
    const input = {action:'writeText',target:'example.txt',content:'合成内容'};
    const invoke = (senderFrame: object, partnerId=owner.partnerId) =>
      request({senderFrame} as IpcMainInvokeEvent,{...owner,partnerId},input);
    await expect(invoke({})).rejects.toThrow('INVALID_IPC_SENDER');
    await expect(invoke(mainFrame,'another')).rejects.toThrow('CREATION_ACCESS_DENIED');
    await expect(invoke(mainFrame)).rejects.toThrow('CREATION_ACCESS_DENIED');
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    partner.defaultPermissionMode='full';
    vi.mocked(dialog.showMessageBox).mockImplementationOnce(async()=>{
      chat.isArchived=true;
      return {response:1,checkboxChecked:false};
    });
    await expect(invoke(mainFrame)).rejects.toThrow('CREATION_ACCESS_DENIED');
    const target = path.join(root,input.target);
    await expect(readFile(target)).rejects.toMatchObject({code:'ENOENT'});
    chat.isArchived=false;
    vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({response:1,checkboxChecked:false});
    expect(await invoke(mainFrame)).toBe('ok');
    expect(dialog.showMessageBox).toHaveBeenLastCalledWith(desktop, expect.objectContaining({detail:target,defaultId:0,cancelId:0}));
    expect(await readFile(target,'utf8')).toBe(input.content);
  } finally { await testRm(root,{recursive:true,force:true}); }
});
