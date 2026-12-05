import { afterEach, expect, it, vi } from 'vitest';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { DesktopNotificationCards } from '../../src/main/settings/DesktopNotificationCards';
import { NOTIFICATION_CARD_IPC, type NotificationCardsSnapshot, type DesktopNotificationMessage } from '../../src/shared/notificationCards';

afterEach(() => vi.useRealTimers());

function setup() {
  const frame = {};
  const contents = { mainFrame: frame, send: vi.fn(), on: vi.fn(), setWindowOpenHandler: vi.fn() };
  const window = { isDestroyed: vi.fn(() => false), webContents: contents, once: vi.fn(), showInactive: vi.fn(), hide: vi.fn(), setBounds: vi.fn(), destroy: vi.fn() };
  const createWindow = vi.fn(() => window as unknown as BrowserWindow);
  let loaded!: () => void;
  const loadWindow = vi.fn(() => new Promise<void>(resolve => { loaded = resolve; }));
  const callbacks = new Map<string, (event: IpcMainInvokeEvent, value: unknown) => unknown>();
  const ipc = { handle: vi.fn((channel, callback) => callbacks.set(channel, callback)), removeHandler: vi.fn() };
  const service = new DesktopNotificationCards({ createWindow, loadWindow, workArea: () => ({ x: -1920, y: 40, width: 1920, height: 1000 }) });
  service.register(ipc as unknown as IpcMain);
  const sender = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const invoke = (action: unknown, event = sender) => callbacks.get(NOTIFICATION_CARD_IPC.control)!(event, action);
  return { service, createWindow, window, contents, ipc, invoke, ready: async () => { loaded(); await Promise.resolve(); }, state: () => invoke({ type: 'get' }) as NotificationCardsSnapshot };
}

const message = (id: string, kind: DesktopNotificationMessage['kind'] = 'completed'): DesktopNotificationMessage => ({ id, kind, title: '星丛 · 合成提醒', body: '合成伙伴有一条提醒。' });

it('creates one lazy window, shows without focus, and places the stack inside the target display work area', async () => {
  vi.useFakeTimers();
  const t = setup();
  expect(t.createWindow).not.toHaveBeenCalled();
  t.service.show(message('one'), vi.fn());
  expect(t.window.showInactive).not.toHaveBeenCalled();
  await t.ready();
  expect(t.window.showInactive).toHaveBeenCalled();
  t.service.show(message('two'), vi.fn());
  expect(t.createWindow).toHaveBeenCalledOnce();
  const bounds = t.window.setBounds.mock.lastCall![0];
  expect(bounds.x + bounds.width).toBe(-12);
  expect(bounds.y + bounds.height).toBe(1028);
  expect(t.state().items).toHaveLength(2);
  t.service.dispose();
});

it('starts expiry after loading, pauses on hover, and leaves approvals visible until resolved or dismissed', async () => {
  vi.useFakeTimers();
  const t = setup();
  t.service.show(message('one'), vi.fn());
  vi.advanceTimersByTime(20000);
  await t.ready();
  vi.advanceTimersByTime(3000);
  const id = t.state().items[0].id;
  t.invoke({ type: 'hover', id, paused: true });
  vi.advanceTimersByTime(20000);
  expect(t.state().items).toHaveLength(1);
  t.invoke({ type: 'hover', id, paused: false });
  t.service.show(message('approval', 'approval'), vi.fn());
  vi.advanceTimersByTime(4999);
  expect(t.state().items).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(t.state().items.map(item => item.kind)).toEqual(['approval']);
  t.service.dismiss('approval');
  expect(t.state().items).toEqual([]);
  expect(t.window.hide).toHaveBeenCalled();
  t.service.dispose();
});

it('keeps callbacks in main, validates the card sender frame and only opens each visible card once', async () => {
  vi.useFakeTimers();
  const t = setup(), open = vi.fn();
  t.service.show(message('private-routing-key'), open);
  await t.ready();
  const id = t.state().items[0].id;
  expect(JSON.stringify(t.state())).not.toContain('private-routing-key');
  expect(() => t.invoke({ type: 'get' }, { sender: {}, senderFrame: {} } as IpcMainInvokeEvent)).toThrow('NOTIFICATION_CARD_SENDER_REJECTED');
  expect(() => t.invoke({ type: 'dismiss', id, untrusted: true })).toThrow();
  t.invoke({ type: 'open', id });
  t.invoke({ type: 'open', id });
  expect(open).toHaveBeenCalledOnce();
  expect(t.state().items).toEqual([]);
  t.service.dispose();
});

it('bounds bursts, exposes three cards at a time and reveals queued reminders after dismissing', async () => {
  vi.useFakeTimers();
  const t = setup();
  t.service.show(message('first', 'approval'), vi.fn());
  await t.ready();
  for (let index = 0; index < 30; index++) t.service.show(message('queued-' + index, 'approval'), vi.fn());
  expect(t.state().hiddenCount).toBe(17);
  let dismissed = 0;
  while (t.state().items.length) {
    t.invoke({ type: 'dismiss', id: t.state().items[0].id });
    dismissed++;
  }
  expect(dismissed).toBe(20);
  t.service.dispose();
});

it('clears without late display after disposal and removes its single IPC registration', async () => {
  vi.useFakeTimers();
  const t = setup();
  t.service.show(message('loading'), vi.fn());
  t.service.dispose();
  await t.ready();
  expect(t.window.showInactive).not.toHaveBeenCalled();
  expect(t.window.destroy).toHaveBeenCalledOnce();
  expect(t.ipc.removeHandler).toHaveBeenCalledWith(NOTIFICATION_CARD_IPC.control);
  t.service.dispose();
  expect(t.ipc.removeHandler).toHaveBeenCalledTimes(1);
});
