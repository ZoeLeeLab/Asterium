import { feedbackToneForState } from '../../../app/feedbackPresentation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail, Plus } from 'lucide-react';
import type { MailSetupInput, MailView } from '../../../../shared/mail';
import type { Partner } from '../../../types/domain';
import { Modal } from '../../ui/Modal';
import { MailAccountEditor } from './MailAccountEditor';
import './mail.css';

const jobStates: Record<string, string> = {
  prepared: '等待对话空闲',
  running: '伙伴正在整理',
  result_received: '已收到，等待写入',
  completed: '已投递',
  failed: '未完成',
  uncertain: '结果待确认',
  blocked: '等待更新授权或对话',
  cancelled: '本批次已结束',
};
export function MailSettingsView({
  partners,
  onDirtyChange,
}: {
  partners: Partner[];
  onDirtyChange(dirty: boolean): void;
}) {
  const api = window.asteriumMail;
  const [view, setView] = useState<MailView>(),
    [selection, setSelection] = useState<string>('new');
  const [newDraft, setNewDraft] = useState(0);
  const [accountDirty, setAccountDirty] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<{ title: string; description: string; action(): void }>();
  const cancelRef = useRef<HTMLButtonElement>(null),
    locked = useRef(false),
    generation = useRef(0);
  const dirty = accountDirty;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const refresh = useCallback(async () => {
    if (!api) return;
    const id = ++generation.current;
    try {
      const data = await api.get();
      if (generation.current === id) setView(data);
    } catch {
      if (generation.current === id) setError('邮箱设置暂时无法读取，请重试。');
    }
  }, [api]);
  useEffect(() => {
    const epoch = generation,
      id = ++epoch.current;
    void api
      ?.get()
      .then((data) => {
        if (epoch.current === id) setView(data);
      })
      .catch(() => {
        if (epoch.current === id) setError('邮箱设置暂时无法读取，请重试。');
      });
    const unsubscribe = api?.onChanged(() => void refresh());
    return () => {
      epoch.current++;
      unsubscribe?.();
    };
  }, [api, refresh]);
  async function perform(operation: () => Promise<MailView>, message = '') {
    if (locked.current) throw Error('MAIL_BUSY');
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const value = await operation();
      generation.current++;
      setView(value);
      setNotice(message);
      return value;
    } catch (e) {
      setError(e instanceof Error ? e.message : '邮箱操作未完成，请重试。');
      throw e;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function confirm(title: string, description: string, action: () => void) {
    setConfirmation({ title, description, action });
  }
  function select(id: string) {
    const action = () => {
      setSelection(id);
      if (id === 'new') setNewDraft((value) => value + 1);
      setError('');
      setNotice('');
    };
    if (accountDirty) confirm('放弃邮箱草稿？', '邮箱地址、授权码和伙伴授权的未保存修改将丢失。', action);
    else action();
  }
  const eligible = partners.filter(
    (p) =>
      !p.isRemoved &&
      !p.isPrototype &&
      (p.sourceMode === 'api_partner' ||
        (p.sourceMode === 'local_cli' && ['codex_cli', 'claude_code'].includes(p.adapterType))),
  );
  const account = view?.accounts.find((a) => a.id === selection);
  const reminderRevision =
    view?.briefings
      .filter((p) => p.accountIds.includes(selection))
      .map((p) => `${p.id}:${p.revision}`)
      .sort()
      .join('|') ?? '';
  if (!api) return <p>请在星丛桌面应用中连接邮箱。</p>;
  return (
    <div className="mail-settings">
      {error && (
        <p data-feedback="error" role="alert" className="form-error">
          {error}
          <button className="text-button" onClick={() => void refresh()}>
            刷新状态
          </button>
        </p>
      )}
      {notice && (
        <p data-feedback="success" role="status" className="mail-hint">
          {notice}
        </p>
      )}
      {!view ? (
        <p className="mail-hint">正在读取邮箱设置…</p>
      ) : (
        <>
          <div className="mail-layout">
            <aside className="mail-account-list" aria-label="已连接邮箱">
              <div className="mail-section-heading">
                <h3>邮箱账号</h3>
                <button
                  className="secondary-button capability-add-button"
                  disabled={busy}
                  onClick={() => select('new')}
                >
                  <Plus size={14} />
                  添加新邮箱
                </button>
              </div>
              {view.accounts.map((a) => (
                <button
                  className={`mail-account-choice ${selection === a.id ? 'is-selected' : ''}`}
                  key={a.id}
                  disabled={busy}
                  aria-pressed={selection === a.id}
                  onClick={() => select(a.id)}
                >
                  <Mail size={18} />
                  <span>
                    <strong>{a.email}</strong>
                    <small>
                      {a.provider === 'qq' ? 'QQ' : '163'} ·{' '}
                      {!a.enabled
                        ? '已暂停'
                        : a.status === 'ready'
                          ? '已连接'
                          : a.status === 'checking'
                            ? '检查中'
                            : '需要检查'}
                      {view.pendingCounts?.[a.id] ? ` · ${view.pendingCounts[a.id]} 封待整理` : ''}
                    </small>
                  </span>
                </button>
              ))}
              {!view.accounts.length && <p className="mail-hint">还没有连接邮箱。</p>}
            </aside>
            <div className="mail-account-content">
              <MailAccountEditor
                key={`${selection}:${account?.revision ?? 0}:${reminderRevision}:${selection === 'new' ? newDraft : 0}`}
                account={account}
                partners={eligible}
                api={api}
                busy={busy}
                view={view}
                onDirtyChange={setAccountDirty}
                onSave={async (input: MailSetupInput) => {
                  try {
                    const next = await perform(
                      () => api.saveSetup(input),
                      input.reminder
                        ? '邮箱和邮件提醒已保存，到点有新邮件时伙伴会来告诉你。'
                        : '邮箱已连接；选择允许查信的伙伴后，可设置接收窗口和提醒时间。',
                    );
                    const saved = next.accounts.find(
                      (a) => a.email.toLowerCase() === input.account.email.toLowerCase(),
                    );
                    if (saved) setSelection(saved.id);
                  } catch {
                    await refresh();
                  }
                }}
                onRemove={() =>
                  account &&
                  confirm(
                    '移除这个邮箱？',
                    '会清理授权码、临时索引并暂停关联提醒；已经发到聊天里的提醒仍保留。',
                    () => {
                      void perform(() => api.removeAccount(account.id))
                        .then(() => setSelection('new'))
                        .catch(() => undefined);
                    },
                  )
                }
                onResync={() =>
                  account &&
                  confirm(
                    '重新同步新信基线？',
                    '会以当前收件箱重新起算，清理该邮箱待处理索引，并暂停关联提醒；历史邮件仍可手动查询。',
                    () => {
                      void perform(() => api.resyncAccount(account.id), '已同步，请核对后重新开启提醒。').catch(
                        () => undefined,
                      );
                    },
                  )
                }
              />
            </div>
          </div>
          {view.jobs.length > 0 && (
            <details className="mail-jobs">
              <summary>
                提醒状态
                {view.jobs.some((j) => ['failed', 'uncertain', 'blocked'].includes(j.state)) ? ' · 有待处理提醒' : ''}
              </summary>
              {view.jobs.slice(0, 20).map((job) => (
                <article className="mail-job" key={job.id}>
                  <div>
                    <strong>{jobStates[job.state] ?? '待检查'}</strong>
                    <small>
                      {new Date(job.createdAt).toLocaleString()} · {job.count} 封
                      {job.remaining ? ` · 另有 ${job.remaining} 封待整理` : ''}
                    </small>
                    {job.error && <p data-feedback={feedbackToneForState(job.state, 'error')}>{job.error}</p>}
                  </div>
                  <div className="mail-actions">
                    {job.canRestore && (
                      <button
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => {
                          void perform(
                            () => api.controlJob(job.id, 'restore'),
                            '已补写收到的提醒，没有再次调用模型。',
                          ).catch(() => undefined);
                        }}
                      >
                        补写已收到提醒
                      </button>
                    )}
                    {job.state === 'failed' && (
                      <button
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => {
                          void perform(() => api.controlJob(job.id, 'retry')).catch(() => undefined);
                        }}
                      >
                        重试整理
                      </button>
                    )}
                    {['prepared', 'running', 'failed', 'blocked'].includes(job.state) && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => {
                          void perform(() => api.controlJob(job.id, 'cancel')).catch(() => undefined);
                        }}
                      >
                        停止本批次
                      </button>
                    )}
                    {job.state === 'uncertain' && (
                      <button
                        className="secondary-button"
                        disabled={busy}
                        onClick={() =>
                          confirm(
                            '已核对原对话？',
                            '仅在确认本次没有成功投递后结束此批次，邮件将重新保留为待处理。结果不明时请先保持现状，避免重复整理。',
                            () => {
                              void perform(() => api.controlJob(job.id, 'resolve')).catch(() => undefined);
                            },
                          )
                        }
                      >
                        核对后结束本批次
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </details>
          )}
        </>
      )}
      {confirmation &&
        createPortal(
          <Modal
            title={confirmation.title}
            description={confirmation.description}
            initialFocusRef={cancelRef}
            onClose={() => setConfirmation(undefined)}
          >
            <div className="modal-body">
              <p>{confirmation.description}</p>
            </div>
            <footer className="modal-footer">
              <button ref={cancelRef} className="secondary-button" onClick={() => setConfirmation(undefined)}>
                取消
              </button>
              <button
                className="danger-button"
                onClick={() => {
                  const action = confirmation.action;
                  setConfirmation(undefined);
                  action();
                }}
              >
                确认
              </button>
            </footer>
          </Modal>,
          document.body,
        )}
    </div>
  );
}
