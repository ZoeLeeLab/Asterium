import { contextBridge, ipcRenderer } from 'electron';
import { NOTIFICATION_CARD_IPC, type AsteriumNotificationCardsApi, type NotificationCardsSnapshot } from '../shared/notificationCards';

contextBridge.exposeInMainWorld('asteriumNotificationCards', {
  get: () => ipcRenderer.invoke(NOTIFICATION_CARD_IPC.control, { type: 'get' }),
  open: id => ipcRenderer.invoke(NOTIFICATION_CARD_IPC.control, { type: 'open', id }),
  dismiss: id => ipcRenderer.invoke(NOTIFICATION_CARD_IPC.control, { type: 'dismiss', id }),
  hover: (id, paused) => ipcRenderer.invoke(NOTIFICATION_CARD_IPC.control, { type: 'hover', id, paused }),
  onChanged(listener) {
    const handler = (_event: Electron.IpcRendererEvent, state: NotificationCardsSnapshot) => listener(state);
    ipcRenderer.on(NOTIFICATION_CARD_IPC.changed, handler);
    return () => ipcRenderer.removeListener(NOTIFICATION_CARD_IPC.changed, handler);
  },
} satisfies AsteriumNotificationCardsApi);
