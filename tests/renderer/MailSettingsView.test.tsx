import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MailSettingsView } from '../../src/renderer/components/settings/mail/MailSettingsView';
import { CapabilityConfigurationCards } from '../../src/renderer/components/settings/CapabilityConfigurationCards';
import { MailAccountEditor } from '../../src/renderer/components/settings/mail/MailAccountEditor';
import { testPartners } from '../fixtures/applicationState';
import type { AsteriumMailApi, MailAccount, MailView } from '../../src/shared/mail';
import { mailTarget } from '../helpers/mailFixture';

const account: MailAccount = {
  id: 'synthetic-mail',
  provider: 'qq',
  email: 'fixture-qq-mail@qq.com',
  revision: 1,
  enabled: true,
  configured: true,
  status: 'ready',
  partnerIds: [mailTarget.partnerId],
};
const view: MailView = {
  accounts: [account],
  briefings: [],
  jobs: [],
  pendingCounts: {},
  backgroundEnabled: true,
  targets: [{ label: '测试伙伴 · 现有单聊', available: true, target: mailTarget }],
};
function api() {
  return {
    get: vi.fn(async () => view),
    onChanged: vi.fn(() => () => undefined),
    testAccount: vi.fn(async () => ({ ok: false, message: '请确认授权码有效。' })),
    saveAccount: vi.fn(async () => view),
    saveSetup: vi.fn(async () => view),
    search: vi.fn(async () => ({ messages: [] })),
    read: vi.fn(),
    removeAccount: vi.fn(),
    resyncAccount: vi.fn(),
    saveBriefing: vi.fn(),
    removeBriefing: vi.fn(),
    checkNow: vi.fn(),
    controlJob: vi.fn(),
  } as unknown as AsteriumMailApi;
}
afterEach(() => vi.unstubAllGlobals());

it('adds one service-connection entry with the expected destination', async () => {
  const open = vi.fn();
  render(<CapabilityConfigurationCards onOpen={open} />);
  fireEvent.click(await screen.findByRole('button', { name: '邮箱' }));
  expect(open).toHaveBeenCalledWith({ kind: 'mail' });
});
it('keeps a connection-error draft intact and never reveals stored authorization codes', async () => {
  const mail = api(),
    save = vi.fn(),
    dirty = vi.fn();
  render(
    <MailAccountEditor
      view={view}
      api={mail}
      partners={[]}
      busy={false}
      onDirtyChange={dirty}
      onSave={save}
      onRemove={vi.fn()}
      onResync={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-qq-mail@qq.com' } });
  const secret = screen.getByLabelText('客户端授权码');
  fireEvent.change(secret, { target: { value: 'synthetic-authorization' } });
  expect(secret).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: '检测连接' }));
  expect(await screen.findByRole('status')).toHaveTextContent('请确认授权码有效。');
  expect(secret).toHaveValue('synthetic-authorization');
  expect(screen.getByLabelText('邮箱地址')).toHaveValue('fixture-qq-mail@qq.com');
  expect(save).not.toHaveBeenCalled();
  expect(dirty).toHaveBeenLastCalledWith(true);
});
it('prompts before abandoning an account draft and excludes unsupported partners', async () => {
  const mail = api();
  vi.stubGlobal('asteriumMail', mail);
  render(
    <MailSettingsView partners={testPartners.map((p) => ({ ...p, isPrototype: false }))} onDirtyChange={vi.fn()} />,
  );
  await screen.findByRole('region', { name: '添加新邮箱' });
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-qq-mail@qq.com' } });
  fireEvent.click(screen.getByRole('button', { name: /fixture-qq-mail@qq.com/ }));
  expect(await screen.findByRole('dialog', { name: '放弃邮箱草稿？' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.getByLabelText('邮箱地址')).toHaveValue('fixture-qq-mail@qq.com');
  expect(screen.queryByText('接回伙伴')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /fixture-qq-mail@qq.com/ }));
  fireEvent.click(screen.getByRole('button', { name: '确认' }));
  await waitFor(() => expect(screen.getByLabelText('邮箱地址')).toBeDisabled());
  expect(screen.getByLabelText('客户端授权码')).toHaveValue('');
  expect(screen.getByLabelText('邮箱地址')).toBeDisabled();
});
it('explains connection steps for the selected provider and keeps accounts usable without any partner grant', async () => {
  const mail = api(),
    save = vi.fn(async () => undefined);
  render(
    <MailAccountEditor
      view={view}
      api={mail}
      partners={[]}
      busy={false}
      onDirtyChange={vi.fn()}
      onSave={save}
      onRemove={vi.fn()}
      onResync={vi.fn()}
    />,
  );
  expect(screen.getByRole('link', { name: 'QQ 邮箱网页版' })).toHaveAttribute('href', 'https://mail.qq.com/');
  expect(screen.queryByRole('heading', { name: '添加新邮箱' })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: '连接设置' }).firstElementChild).toContainElement(
    screen.getByRole('radiogroup', { name: '邮箱服务商' }),
  );
  expect(screen.getByLabelText('客户端授权码')).toHaveAccessibleDescription('（这里填授权码，不是邮箱登录密码）');
  expect(screen.queryByRole('switch', { name: /启用此邮箱/ })).not.toBeInTheDocument();
  expect(screen.getByText(/未选择伙伴时，不会由伙伴读取邮箱或定时提醒/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: '163 邮箱' }));
  expect(screen.getByRole('link', { name: '163 邮箱网页版' })).toHaveAttribute('href', 'https://mail.163.com/');
  expect(screen.getByText(/新增授权密码/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-163-mail@163.com' } });
  fireEvent.change(screen.getByLabelText('客户端授权码'), { target: { value: 'synthetic-authorization' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '连接并保存' })));
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      account: expect.objectContaining({ enabled: true, partnerIds: [], provider: 'netease163' }),
    }),
  );
});
it('opens a fresh account draft after confirming discard when adding another new mailbox', async () => {
  const mail = api();
  vi.stubGlobal('asteriumMail', mail);
  render(<MailSettingsView partners={[]} onDirtyChange={vi.fn()} />);
  await screen.findByRole('region', { name: '添加新邮箱' });
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-qq-mail@qq.com' } });
  fireEvent.click(screen.getByRole('button', { name: '添加新邮箱' }));
  expect(await screen.findByRole('dialog', { name: '放弃邮箱草稿？' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '确认' }));
  expect(screen.getByLabelText('邮箱地址')).toHaveValue('');
});
it('configures enabled reminders alongside partner access with one save and no duplicate consent or timezone controls', async () => {
  const save = vi.fn(async () => undefined),
    mail = api();
  const partner = { ...testPartners[0], id: mailTarget.partnerId, isPrototype: false };
  render(
    <MailAccountEditor
      view={view}
      api={mail}
      partners={[partner]}
      busy={false}
      onDirtyChange={vi.fn()}
      onSave={save}
      onRemove={vi.fn()}
      onResync={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'fixture-qq-mail@qq.com' } });
  fireEvent.change(screen.getByLabelText('客户端授权码'), { target: { value: 'synthetic-authorization' } });
  fireEvent.click(screen.getByRole('switch', { name: `授权 ${partner.publicIdentity.displayName}` }));
  expect(screen.queryByRole('switch', { name: /允许伙伴分析邮件|开启定时简报/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('时区')).not.toBeInTheDocument();
  expect(screen.getByLabelText('提醒时间 1')).toHaveValue('09:00');
  expect(screen.getByText(/会使用该伙伴的模型额度/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '连接并保存' }));
  expect(save).not.toHaveBeenCalled();
  const target = screen.getByLabelText('接收消息窗口') as HTMLSelectElement;
  fireEvent.change(target, { target: { value: target.options[1].value } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '连接并保存' })));
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      account: expect.objectContaining({ partnerIds: [partner.id] }),
      reminder: { target: mailTarget, times: ['09:00', '13:00', '19:00'] },
    }),
  );
});
it('keeps partner, receiving window and times in one row and transfers responsibility without revoking query access', async () => {
  const partners = testPartners.slice(0, 2).map((p, i) => ({ ...p, id: `synthetic-row-partner-${i}`, isPrototype: false }));
  const rowView = { ...view, targets: partners.map((p) => ({
    label: p.publicIdentity.displayName + '的测试对话', available: true,
    target: { ...mailTarget, partnerId: p.id },
  })) };
  const mail = api();
  render(<MailAccountEditor view={rowView} api={mail} partners={partners} busy={false}
    onDirtyChange={vi.fn()} onSave={vi.fn(async () => undefined)} onRemove={vi.fn()} onResync={vi.fn()} />);
  for (const p of partners) fireEvent.click(screen.getByRole('switch', { name: `授权 ${p.publicIdentity.displayName}` }));
  const first = screen.getByRole('group', { name: `${partners[0].publicIdentity.displayName}的邮箱权限` });
  const second = screen.getByRole('group', { name: `${partners[1].publicIdentity.displayName}的邮箱权限` });
  expect(within(first).getByLabelText('接收消息窗口')).toBeInTheDocument();
  expect(within(first).getByLabelText('提醒时间 1')).toHaveValue('09:00');
  expect(within(second).queryByLabelText('接收消息窗口')).not.toBeInTheDocument();
  fireEvent.click(within(second).getByRole('button', { name: '交给 TA 提醒' }));
  expect(within(first).queryByLabelText('接收消息窗口')).not.toBeInTheDocument();
  expect(within(second).getByLabelText('接收消息窗口')).toHaveValue('');
  expect(within(second).getByLabelText('提醒时间 1')).toHaveValue('09:00');
  expect(screen.getAllByRole('switch').every((input) => (input as HTMLInputElement).checked)).toBe(true);
  expect(screen.getAllByLabelText('接收消息窗口')).toHaveLength(1);
});
