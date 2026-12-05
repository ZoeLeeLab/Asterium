import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { GeneralSettingsView } from '../../src/renderer/components/settings/GeneralSettingsView';
import { SettingsPage } from '../../src/renderer/pages/SettingsPage';
import { PrototypeProvider } from '../../src/renderer/app/PrototypeProvider';
import { DEFAULT_GENERAL_SETTINGS, type GeneralSettingsSnapshot } from '../../src/shared/generalSettings';

afterEach(() => { window.asteriumGeneralSettings = undefined; });
it('orders the five menu groups and opens general settings without breaking partner links', async () => {
  const view = render(<MemoryRouter initialEntries={['/settings']}><PrototypeProvider><SettingsPage /></PrototypeProvider></MemoryRouter>);
  await screen.findByRole('heading', { name: '通用' });
  const nav = screen.getByRole('navigation', { name: '设置菜单' });
  expect(within(nav).getAllByRole('button').map(button => button.textContent?.replace(/浅色|深色|\d+/g, '').trim())).toEqual(['通用', '外观', '伙伴管理', '记忆', '自动化', '伙伴能力中心', '归档', '文件缓存', '关于']);
  expect(nav.querySelectorAll('.settings-nav-group')).toHaveLength(5);
  fireEvent.click(within(nav).getByRole('button', { name: '伙伴管理' })); await screen.findByRole('heading', { name: '伙伴管理' });
  view.unmount(); render(<MemoryRouter initialEntries={['/settings/partners']}><PrototypeProvider><SettingsPage /></PrototypeProvider></MemoryRouter>);
  await screen.findByRole('heading', { name: '伙伴管理' });
});

it('saves the reminder presentation and previews through the desktop bridge', async () => {
  let snapshot: GeneralSettingsSnapshot = { revision: 0, settings: structuredClone(DEFAULT_GENERAL_SETTINGS), startupSupported: false };
  const previewNotification = vi.fn(async () => undefined);
  const update = vi.fn(async patch => {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, settings: { ...snapshot.settings, ...patch } };
    return snapshot;
  });
  window.asteriumGeneralSettings = { get: async () => snapshot, update, previewNotification, onChanged: () => () => {} };
  render(<GeneralSettingsView />);
  const system = await screen.findByRole('radio', { name: '系统通知' });
  await waitFor(() => expect(system).toBeEnabled());
  fireEvent.click(system);
  await waitFor(() => expect(update).toHaveBeenCalledWith({ notificationPresentation: 'system' }));
  await waitFor(() => expect(system).toBeChecked());
  fireEvent.click(screen.getByRole('button', { name: '预览提醒' }));
  await waitFor(() => expect(previewNotification).toHaveBeenCalledOnce());
});
it('applies committed changes, handles push updates and retains the old value on a failed save', async () => {
  let snapshot: GeneralSettingsSnapshot = { revision: 0, settings: structuredClone(DEFAULT_GENERAL_SETTINGS), startupSupported: false };
  let changed!: (s: GeneralSettingsSnapshot) => void;
  const update = vi.fn(async () => { throw new Error('disk'); });
  window.asteriumGeneralSettings = { get: vi.fn(async () => snapshot), update, onChanged: listener => { changed = listener; return vi.fn(); } };
  render(<GeneralSettingsView />);
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Ctrl+Enter 发送' })).toBeEnabled());
  fireEvent.click(screen.getByRole('radio', { name: 'Ctrl+Enter 发送' }));
  await screen.findByRole('alert'); expect(screen.getByRole('radio', { name: 'Enter 发送' })).toBeChecked();
  await act(async () => { snapshot = { ...snapshot, revision: 2, settings: { ...snapshot.settings, sendShortcut: 'ctrl_enter' } }; changed(snapshot); });
  expect(screen.getByRole('radio', { name: 'Ctrl+Enter 发送' })).toBeChecked();
  await act(async () => { changed({ ...snapshot, revision: 1, settings: DEFAULT_GENERAL_SETTINGS }); });
  expect(screen.getByRole('radio', { name: 'Ctrl+Enter 发送' })).toBeChecked();
  expect(screen.getByText('截图快捷键')).toBeVisible();
  expect(screen.getByText('Ctrl+Shift+A', { selector: 'kbd' })).toBeVisible();
  expect(screen.queryByRole('combobox', { name: '截图快捷键' })).not.toBeInTheDocument();
  expect(screen.getByRole('switch', { name: /开启自启动/ })).toBeDisabled();
  expect(screen.getByRole('link', { name: '前往关于页查看更新与设置' })).toHaveAttribute('href', '#/settings?section=about');
});
