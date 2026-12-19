import { useFeedbackState } from '../../../app/useFeedbackState';
import { useEffect, useState } from 'react';
import type { QQBotAccount, QQInput, QQView } from '../../../../shared/qq';
import { qqInputSchema } from '../../../../shared/qq';
import { automationTargetKey } from '../../../../shared/automations';
import { SwitchInput } from '../../ui/SwitchInput';

function initial(a?: QQBotAccount) {
  return {
    id: a?.id,
    revision: a?.revision,
    name: a?.name ?? '',
    appId: a?.appId ?? '',
    secret: '',
    enabled: a?.enabled ?? true,
    targetKey: a ? automationTargetKey(a.target) : '',
  };
}
export function QQBotEditor({
  account,
  view,
  busy,
  onDirtyChange,
  onSave,
}: {
  account?: QQBotAccount;
  view: QQView;
  busy: boolean;
  onDirtyChange(dirty: boolean): void;
  onSave(input: QQInput): Promise<void>;
}) {
  const [form, setForm] = useState(() => initial(account)),
    [base, setBase] = useState(() => initial(account)),
    [error, setError, errorTone, setErrorFeedback] = useFeedbackState();
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  // Refresh a clean editor before committing a render. A dirty draft keeps its
  // original revision so external edits are detected as a save conflict.
  if (!dirty && account?.revision !== base.revision) {
    const next = initial(account);
    setForm(next);
    setBase(next);
  }
  const chosen = view.targets.find(
    (t) => automationTargetKey(t.target) === form.targetKey,
  );
  async function save() {
    const { targetKey: _key, secret, ...fields } = form;
    void _key;
    const parsed = qqInputSchema.safeParse({
      ...fields,
      ...(secret.trim() ? { secret } : {}),
      target: chosen?.target,
    });
    if (!parsed.success) {
      setErrorFeedback(parsed.error.issues[0]?.message ?? '请检查连接设置。', 'warning');
      return;
    }
    if (!account && !secret.trim()) {
      setErrorFeedback('请填写机器人 AppSecret。', 'warning');
      return;
    }
    setError('');
    try {
      await onSave(parsed.data);
      setForm((f) => ({ ...f, secret: '' }));
      setBase({ ...form, secret: '' });
    } catch {
      /* parent shows sanitized error */
    }
  }
  return (
    <section className="qq-editor" aria-label="QQ 机器人设置">
      <div className="qq-fields">
        <label>
          连接名称
          <input
            value={form.name}
            maxLength={80}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="例如：小伙伴的 QQ"
          />
        </label>
        <label>
          机器人 AppID
          <input
            value={form.appId}
            maxLength={20}
            inputMode="numeric"
            autoComplete="off"
            onChange={(e) => setForm({ ...form, appId: e.target.value })}
          />
        </label>
        <label className="qq-wide">
          <span>
            AppSecret <small>（机器人密钥，不是 QQ 密码）</small>
          </span>
          <input
            type="password"
            value={form.secret}
            maxLength={256}
            autoComplete="new-password"
            onChange={(e) => setForm({ ...form, secret: e.target.value })}
            placeholder={
              account?.configured
                ? '已加密保存，留空保留原密钥'
                : '填写开放平台提供的 AppSecret'
            }
          />
        </label>
      </div>
      <section className="qq-section">
        <label>
          继续聊天的伙伴与窗口
          <select
            value={form.targetKey}
            onChange={(e) => setForm({ ...form, targetKey: e.target.value })}
          >
            <option value="">选择已有单聊</option>
            {form.targetKey && !chosen && (
              <option value={form.targetKey} disabled>
                原对话已不可用，请重新选择
              </option>
            )}
            {view.targets.map((t) => (
              <option
                key={automationTargetKey(t.target)}
                value={automationTargetKey(t.target)}
                disabled={!t.available}
              >
                {t.label}
                {t.available ? '' : ' · 暂不可用'}
              </option>
            ))}
          </select>
        </label>
        <p className="qq-hint">
          先在星丛里和 Codex、Claude Code 或直连伙伴完成一次对话，再选择窗口。QQ
          和该窗口共用上下文及权限，使用对应账号或 API
          额度，忙碌时排队；归档、删除或重新绑定后需要重新选择。
        </p>
        <label className="qq-switch">
          <span>启用 QQ 连接</span>
          <SwitchInput
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
          />
        </label>
      </section>
      {error && (
        <p data-feedback={errorTone} className="form-error" role={errorTone === 'error' ? 'alert' : 'status'}>
          {error}
        </p>
      )}
      {dirty && account && account.revision !== form.revision && (
        <p className="qq-hint" role="status">
          连接设置已更新。
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              const next = initial(account);
              setForm(next);
              setBase(next);
              setError('');
            }}
          >
            放弃草稿并重新载入
          </button>
        </p>
      )}
      <div className="qq-actions">
        <button
          type="button"
          className="primary-button"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? '正在保存…' : account ? '保存更改' : '保存并连接'}
        </button>
      </div>
    </section>
  );
}
