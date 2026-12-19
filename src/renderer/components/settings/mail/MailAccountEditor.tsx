import { useFeedbackState } from '../../../app/useFeedbackState';
import { useEffect, useId, useState } from 'react';
import type { AsteriumMailApi, MailAccount, MailAccountInput, MailSetupInput, MailView } from '../../../../shared/mail';
import { MAIL_DEFAULT_TIMES, mailAccountInputSchema, mailSetupInputSchema } from '../../../../shared/mail';
import { automationTargetKey } from '../../../../shared/automations';
import type { Partner } from '../../../types/domain';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { MailProviderGuide } from './MailProviderGuide';
import type { MailReminderDraft } from './MailReminderFields';
import { MailPartnerSettings } from './MailPartnerSettings';

export function MailAccountEditor({
  account,
  partners,
  api,
  busy,
  view,
  onDirtyChange,
  onSave,
  onRemove,
  onResync,
}: {
  account?: MailAccount;
  partners: Partner[];
  api: AsteriumMailApi;
  busy: boolean;
  view: Pick<MailView, 'targets' | 'briefings' | 'backgroundEnabled'>;
  onDirtyChange(dirty: boolean): void;
  onSave(input: MailSetupInput): Promise<void>;
  onRemove(): void;
  onResync(): void;
}) {
  const [initial] = useState<MailAccountInput>(() => ({
    ...(account ? { id: account.id, revision: account.revision } : {}),
    provider: account?.provider ?? 'qq',
    email: account?.email ?? '',
    enabled: account?.enabled ?? true,
    partnerIds: account?.partnerIds ?? [],
  }));
  const secretHintId = useId();
  const [form, setForm] = useState(() => ({
      ...initial,
      enabled: true,
      partnerIds: initial.partnerIds.filter((id) => partners.some((p) => p.id === id)),
    })),
    [secret, setSecret] = useState('');
  const [initialReminder] = useState<MailReminderDraft>(() => {
    const plan = account
      ? [...view.briefings]
          .sort((a, b) => Number(b.enabled) - Number(a.enabled))
          .find((p) => p.accountIds.includes(account.id) && form.partnerIds.includes(p.target.partnerId))
      : undefined;
    return {
      partnerId: plan?.target.partnerId ?? form.partnerIds[0] ?? '',
      target: plan ? automationTargetKey(plan.target) : '',
      times: plan?.times ?? [...MAIL_DEFAULT_TIMES],
    };
  });
  const [reminder, setReminder] = useState(initialReminder);
  const [testing, setTesting] = useState(false),
    [notice, setNotice, noticeTone, setNoticeFeedback] = useFeedbackState('info'),
    [error, setError, errorTone, setErrorFeedback] = useFeedbackState();
  const needsActivation = Boolean(
    account &&
    form.partnerIds.length &&
    !view.briefings.some(
      (p) => p.enabled && p.accountIds.includes(account.id) && automationTargetKey(p.target) === reminder.target,
    ),
  );
  const dirty =
    JSON.stringify(form) !== JSON.stringify(initial) ||
    JSON.stringify(reminder) !== JSON.stringify(initialReminder) ||
    Boolean(secret) ||
    needsActivation;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  function input() {
    const result = mailAccountInputSchema.safeParse({ ...form, ...(secret.trim() ? { secret } : {}) });
    if (!result.success) {
      setErrorFeedback(result.error.issues[0]?.message ?? '请检查邮箱地址和授权码。', 'warning');
      return;
    }
    setError('');
    return result.data;
  }
  function save() {
    const accountInput = input();
    if (!accountInput) return;
    const target = view.targets.find(
      (t) =>
        t.available && t.target.partnerId === reminder.partnerId && automationTargetKey(t.target) === reminder.target,
    )?.target;
    const setup = mailSetupInputSchema.safeParse({
      account: accountInput,
      ...(form.partnerIds.length ? { reminder: { target, times: reminder.times } } : {}),
    });
    if (!setup.success) {
      setErrorFeedback('请选择负责提醒的伙伴、接收消息窗口和有效的提醒时间。', 'warning');
      return;
    }
    void onSave(setup.data);
  }
  return (
    <section className="mail-account-editor" aria-label={account ? '邮箱账号设置' : '添加新邮箱'}>
      <section className="mail-editor-section" aria-label="连接设置">
        <div className="mail-provider-row">
          <SegmentedControl
            label="邮箱服务商"
            value={form.provider}
            disabled={Boolean(account) || busy || testing}
            options={[
              { value: 'qq', label: 'QQ 邮箱' },
              { value: 'netease163', label: '163 邮箱' },
            ]}
            onChange={(provider) => setForm({ ...form, provider })}
          />
          {account && (
            <span className="mail-status">
              {!account.enabled
                ? '已暂停'
                : (
                    {
                      ready: '已连接',
                      checking: '检查中',
                      unchecked: '待检测',
                      error: '连接异常',
                      needs_sync: '需要重新同步',
                    } as const
                  )[account.status]}
            </span>
          )}
        </div>
        <MailProviderGuide provider={form.provider} />
        <div className="mail-field-grid">
          <label>
            邮箱地址
            <input
              autoComplete="off"
              type="email"
              value={form.email}
              disabled={Boolean(account) || busy || testing}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder={form.provider === 'qq' ? '你的邮箱@qq.com' : '你的邮箱@163.com'}
            />
          </label>
          <label>
            <span className="mail-input-label">
              客户端授权码 <small id={secretHintId}>（这里填授权码，不是邮箱登录密码）</small>
            </span>
            <input
              aria-label="客户端授权码"
              aria-describedby={secretHintId}
              autoComplete="new-password"
              type="password"
              maxLength={256}
              value={secret}
              disabled={busy || testing}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={account?.configured ? '已加密保存；留空保留，填写可更新' : '填写邮箱生成的授权码'}
            />
          </label>
        </div>
        <p className="mail-hint">先在邮箱网页版开启 IMAP，再生成客户端授权码。星丛只读收件箱，不改变邮件已读状态。</p>
        <p className="mail-hint">授权码会加密保存，伙伴无法查看。</p>
        {account && !account.enabled && (
          <p className="mail-hint">此邮箱此前已暂停，保存更改后恢复连接。伙伴查信权限以你的选择为准。</p>
        )}
      </section>
      <section className="mail-editor-section" aria-label="伙伴与提醒">
        <h4>允许哪些伙伴查信</h4>
        <p className="mail-hint">
          选择接收窗口和时间，保存后就会定时查阅并发送提醒。
          先和伙伴完成一次对话，再选择接收窗口；对话归档、删除或重新绑定后，请重新选择。
          按电脑本地时间执行，有新邮件时会使用该伙伴的模型额度。
          {!form.partnerIds.length && '未选择伙伴时，不会由伙伴读取邮箱或定时提醒。'}
          {!partners.length && '请先添加 Codex、Claude Code 或直连伙伴。'}
        </p>
        <MailPartnerSettings
          partnerIds={form.partnerIds}
          partners={partners}
          view={view}
          value={reminder}
          disabled={busy || testing}
          onChange={setReminder}
          onGrantChange={(partnerIds) => {
            setForm({ ...form, partnerIds });
            if (!partnerIds.includes(reminder.partnerId))
              setReminder({ partnerId: partnerIds[0] ?? '', target: '', times: [...MAIL_DEFAULT_TIMES] });
          }}
        />
      </section>
      <section className="mail-editor-section" aria-label="保存邮箱设置">
        {account?.error && <p data-feedback={account.status === 'needs_sync' ? 'warning' : 'error'} className="mail-hint">{account.error}</p>}
        {account?.lastCheckedAt && (
          <p className="mail-hint">最近检查：{new Date(account.lastCheckedAt).toLocaleString()}</p>
        )}
        {error && (
          <p data-feedback={errorTone} role={errorTone === 'error' ? 'alert' : 'status'} className="form-error">
            {error}
          </p>
        )}
        {notice && (
          <p data-feedback={noticeTone} role="status" className="mail-hint">
            {notice}
          </p>
        )}
        <div className="mail-actions">
          <button
            className="secondary-button"
            disabled={busy || testing}
            onClick={() => {
              const value = input();
              if (!value) return;
              setTesting(true);
              setNotice('正在检测连接…');
              void api
                .testAccount(value)
                .then((r) => setNoticeFeedback(r.message, r.ok ? 'success' : 'error'))
                .catch(() => setError('连接检测未完成，请稍后重试。'))
                .finally(() => setTesting(false));
            }}
          >
            检测连接
          </button>
          <button className="primary-button" disabled={busy || testing || Boolean(account && !dirty)} onClick={save}>
            {busy ? '保存中…' : account ? '保存更改' : '连接并保存'}
          </button>
          {account?.status === 'needs_sync' && (
            <button className="secondary-button" disabled={busy || testing || dirty} onClick={onResync}>
              重新同步基线
            </button>
          )}
          {account && (
            <button className="text-button" disabled={busy || testing} onClick={onRemove}>
              移除邮箱
            </button>
          )}
        </div>
      </section>
    </section>
  );
}
