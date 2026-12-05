import { BrowserWindow } from 'electron';

export function createNotificationCardWindow(preload: string) {
  return new BrowserWindow({
    width: 400, height: 166, show: false, frame: false, transparent: true,
    resizable: false, movable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
    title: '星丛提醒', backgroundColor: '#00000000',
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
}
