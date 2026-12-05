import type { BrowserWindow, IpcMain, IpcMainInvokeEvent, Rectangle } from 'electron';
import { z } from 'zod';
import { NOTIFICATION_CARD_IPC, type DesktopNotificationMessage, type NotificationCardsSnapshot } from '../../shared/notificationCards';

const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('get') }).strict(),
  z.object({ type: z.enum(['open', 'dismiss']), id: z.string().min(1).max(30) }).strict(),
  z.object({ type: z.literal('hover'), id: z.string().min(1).max(30), paused: z.boolean() }).strict(),
]);
const MAX_CARDS = 3;
const MAX_PENDING = 20;
const CARD_LIFETIME = 8000;
const CARD_HEIGHT = 150;
const CARD_GAP = 10;
const WINDOW_PADDING = 8;

interface CardEntry {
  id: string;
  message: DesktopNotificationMessage;
  open: () => void;
  remaining: number;
  paused: boolean;
  startedAt?: number;
  timer?: ReturnType<typeof setTimeout>;
}

/** Owns a single, lazy desktop surface and the lifetime of its pending reminders. */
export class DesktopNotificationCards {
  private window?: BrowserWindow;
  private ipc?: IpcMain;
  private ready = false;
  private disposed = false;
  private sequence = 0;
  private entries: CardEntry[] = [];

  constructor(private readonly options: {
    createWindow: () => BrowserWindow;
    loadWindow: (window: BrowserWindow) => Promise<unknown>;
    workArea: () => Rectangle;
    now?: () => number;
  }) {}

  register(ipc: IpcMain) {
    if (this.ipc || this.disposed) throw Error('NOTIFICATION_CARDS_ALREADY_REGISTERED');
    this.ipc = ipc;
    ipc.handle(NOTIFICATION_CARD_IPC.control, (event, value: unknown) => this.control(event, value));
  }

  show(message: DesktopNotificationMessage, open: () => void) {
    if (this.disposed) return;
    this.dismiss(message.id);
    this.entries.push({ id: String(++this.sequence), message, open, remaining: CARD_LIFETIME, paused: false });
    if (this.entries.length > MAX_PENDING) {
      const oldest = this.entries.find(entry => entry.message.kind !== 'approval') ?? this.entries[0];
      this.remove(oldest);
    }
    try {
      this.ensureWindow();
      this.sync();
    } catch {
      this.clear();
      console.error('DESKTOP_NOTIFICATION_CARD_UNAVAILABLE');
    }
  }

  dismiss(key: string) {
    const entry = this.entries.find(item => item.message.id === key);
    if (entry) { this.remove(entry); this.sync(); }
  }

  private snapshot(): NotificationCardsSnapshot {
    return {
      items: this.entries.slice(-MAX_CARDS).map(({ id, message }) => ({ id, kind: message.kind, title: message.title, body: message.body })),
      hiddenCount: Math.max(0, this.entries.length - MAX_CARDS),
    };
  }

  private ensureWindow() {
    if (this.window && !this.window.isDestroyed()) return;
    const window = this.window = this.options.createWindow();
    this.ready = false;
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('render-process-gone', () => { this.clear(); window.destroy(); });
    window.once('closed', () => {
      if (this.window !== window) return;
      this.window = undefined;
      this.ready = false;
      this.clear();
    });
    void this.options.loadWindow(window).then(() => {
      if (this.disposed || this.window !== window || window.isDestroyed()) return;
      this.ready = true;
      this.sync();
    }).catch(() => {
      if (this.window !== window) return;
      this.clear();
      if (!window.isDestroyed()) window.destroy();
      console.error('DESKTOP_NOTIFICATION_CARD_LOAD_FAILED');
    });
  }

  private control(event: IpcMainInvokeEvent, value: unknown) {
    const window = this.window;
    if (this.disposed || !window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw Error('NOTIFICATION_CARD_SENDER_REJECTED');
    }
    const action = actionSchema.parse(value);
    if (action.type === 'get') return this.snapshot();
    const entry = this.entries.find(item => item.id === action.id);
    if (!entry || !this.snapshot().items.some(item => item.id === action.id)) return;
    if (action.type === 'hover') {
      entry.paused = action.paused;
      if (action.paused) this.pauseTimer(entry);
      else this.sync();
      return;
    }
    this.remove(entry);
    this.sync();
    if (action.type === 'open') entry.open();
  }

  private pauseTimer(entry: CardEntry) {
    if (!entry.timer) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    entry.remaining = Math.max(0, entry.remaining - ((this.options.now ?? Date.now)() - entry.startedAt!));
    entry.startedAt = undefined;
  }

  private remove(entry: CardEntry) {
    this.pauseTimer(entry);
    this.entries = this.entries.filter(item => item !== entry);
  }

  private sync() {
    const window = this.window;
    if (!window || window.isDestroyed() || !this.ready) return;
    const state = this.snapshot();
    window.webContents.send(NOTIFICATION_CARD_IPC.changed, state);
    if (!state.items.length) { window.hide(); return; }
    this.reposition();
    window.showInactive();
    for (const entry of this.entries) {
      if (!state.items.some(item => item.id === entry.id)) { this.pauseTimer(entry); entry.paused = false; continue; }
      if (entry.message.kind === 'approval' || entry.timer || entry.paused) continue;
      entry.startedAt = (this.options.now ?? Date.now)();
      entry.timer = setTimeout(() => { this.remove(entry); this.sync(); }, entry.remaining);
    }
  }

  reposition() {
    const window = this.window;
    if (!window || window.isDestroyed() || !this.entries.length) return;
    const area = this.options.workArea();
    const width = Math.min(400, area.width - 24);
    const count = Math.min(MAX_CARDS, this.entries.length);
    const height = Math.min(area.height - 24, count * CARD_HEIGHT + (count - 1) * CARD_GAP + WINDOW_PADDING * 2 + (this.entries.length > MAX_CARDS ? 26 : 0));
    window.setBounds({ x: area.x + area.width - width - 12, y: area.y + area.height - height - 12, width, height });
  }

  clear() {
    for (const entry of this.entries) this.pauseTimer(entry);
    this.entries = [];
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send(NOTIFICATION_CARD_IPC.changed, this.snapshot());
      this.window.hide();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.ipc?.removeHandler(NOTIFICATION_CARD_IPC.control);
    this.ipc = undefined;
    const window = this.window;
    this.window = undefined;
    if (window && !window.isDestroyed()) window.destroy();
  }
}
