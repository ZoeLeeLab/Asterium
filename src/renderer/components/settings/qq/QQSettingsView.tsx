import { feedbackToneForState } from '../../../app/feedbackPresentation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import type {
  QQAccountAction,
  QQJobAction,
  QQView,
} from '../../../../shared/qq';
import { Modal } from '../../ui/Modal';
import { QQBotEditor } from './QQBotEditor';
import './qq.css';

const connectionStates = {
  paused: '已暂停',
  disconnected: '连接已断开',
  connecting: '正在连接',
  connected: '已连接 QQ',
  error: '连接未完成',
};
const jobStates = {
  queued: '等待窗口空闲',
  starting: '正在交给伙伴',
  running: '伙伴正在回复',
  waiting_approval: '请回星丛确认',
  result_received: '回复待保存',
  result_saved: '准备发送到 QQ',
  sending: '正在发送到 QQ',
  delivered: '已发到 QQ',
  failed: '本轮未完成',
  uncertain: '结果待确认',
  cancelled: '本轮已结束',
};
export function QQSettingsView({
  onDirtyChange,
}: {
  onDirtyChange(dirty: boolean): void;
}) {
  const api = window.asteriumQQ;
  const [view, setView] = useState<QQView>(),
    [selected, setSelected] = useState('new'),
    [draft, setDraft] = useState(0);
  const [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [pair, setPair] = useState<{ code: string; expiresAt: string }>();
  const [confirm, setConfirm] = useState<{
    title: string;
    description: string;
    action(): void;
  }>();
  const cancelRef = useRef<HTMLButtonElement>(null),
    locked = useRef(false),
    epoch = useRef(0);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const refresh = useCallback(async () => {
    const generation = ++epoch.current;
    try {
      const data = await api?.get();
      if (epoch.current === generation && data) setView(data);
    } catch {
      if (epoch.current === generation)
        setError('QQ 设置暂时无法读取，请重试。');
    }
  }, [api]);
  useEffect(() => {
    const generation = epoch,
      request = ++generation.current;
    void api
      ?.get()
      .then((data) => {
        if (generation.current === request) setView(data);
      })
      .catch(() => {
        if (generation.current === request)
          setError('QQ 设置暂时无法读取，请重试。');
      });
    const off = api?.onChanged(() => void refresh());
    return () => {
      generation.current++;
      off?.();
    };
  }, [api, refresh]);
  const account = view?.accounts.find((a) => a.id === selected),
    status = account && view?.statuses[account.id];
  async function perform<T>(action: () => Promise<T>): Promise<T> {
    if (locked.current) throw Error('正在处理，请稍后。');
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      return await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'QQ 操作未完成，请重试。');
      throw e;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function navigate(next: string) {
    const action = () => {
      setSelected(next);
      setPair(undefined);
      setDirty(false);
      setError('');
      setNotice('');
      if (next === 'new') setDraft((n) => n + 1);
    };
    if (dirty)
      setConfirm({
        title: '放弃未保存的修改？',
        description: '当前输入尚未保存，切换后需要重新填写。',
        action,
      });
    else action();
  }
  function accountAction(action: QQAccountAction['action']) {
    if (!account || !api) return;
    const run = () => {
      void perform(async () => {
        const data = await api.accountAction({
          id: account.id,
          revision: account.revision,
          action,
        });
        epoch.current++;
        setView(data);
        setPair(undefined);
        if (action === 'remove') navigate('new');
      }).catch(() => undefined);
    };
    if (action === 'remove' || action === 'pause' || action === 'unpair')
      setConfirm({
        title:
          action === 'remove'
            ? '移除这个机器人？'
            : action === 'unpair'
              ? '解除 QQ 绑定？'
              : '暂停 QQ 连接？',
        description:
          '未完成的 QQ 任务将停止接收结果，已经开始的原生操作可能仍在结束中。星丛原对话保留。',
        action: run,
      });
    else run();
  }
  function jobAction(id: string, action: QQJobAction['action']) {
    if (!api) return;
    setConfirm({
      title:
        action === 'send_result'
          ? '补发已有回复？'
          : action === 'resolve'
            ? '结束这条待确认任务？'
            : '停止这条 QQ 任务？',
      description:
        action === 'send_result'
          ? '仅补发已保存的文字，不会再次调用伙伴。请先核对 QQ 是否已经收到，平台无法确认的发送可能重复。'
          : '不会自动重新执行。已经开始的操作需在星丛原对话核对。',
      action: () => {
        void perform(async () => {
          const data = await api.jobAction({ id, action });
          epoch.current++;
          setView(data);
        }).catch(() => undefined);
      },
    });
  }
  if (!api) return <p>请在星丛桌面应用中配置 QQ。</p>;
  return (
    <div className="qq-settings">
      <section className="qq-guide" aria-label="连接方法">
        <strong>在 QQ 继续和星丛伙伴聊天</strong>
        <ol>
          <li>
            在{' '}
            <a href="https://q.qq.com/" target="_blank" rel="noreferrer">
              QQ 开放平台
            </a>{' '}
            创建机器人，开启私聊事件并添加测试成员，取得 AppID 和 AppSecret。
          </li>
          <li>
            保存连接，生成绑定口令；用自己的 QQ 添加该机器人，私聊发送完整口令。
          </li>
          <li>
            绑定后直接发文字即可。星丛需保持运行，最小化或收进托盘也可以；审批和附件暂时回星丛处理。
          </li>
        </ol>
        <p>
          机器人是否可创建、发布及可回复范围，以 QQ
          开放平台给你的实际权限为准。首版不接 QQ 群聊。
        </p>
      </section>
      {!view && !error && <p role="status">正在读取 QQ 设置…</p>}
      {error && (
        <p data-feedback="error" role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && <p data-feedback="success" role="status">{notice}</p>}
      {view && (
        <>
          {!view.backgroundEnabled && (
            <p className="qq-hint" role="status">
              当前实例未开启后台服务，仅保存配置，不连接 QQ。
            </p>
          )}
          <div className="qq-layout">
            <aside className="qq-panel" aria-label="QQ 机器人列表">
              <header className="qq-heading">
                <h3>机器人</h3>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy}
                  onClick={() => navigate('new')}
                >
                  <Plus size={14} />
                  添加机器人
                </button>
              </header>
              {!view.accounts.length && (
                <p className="qq-hint">还没有连接机器人。</p>
              )}
              {view.accounts.map((a) => (
                <button
                  type="button"
                  className={`qq-choice${selected === a.id ? ' is-selected' : ''}`}
                  key={a.id}
                  disabled={busy}
                  onClick={() => navigate(a.id)}
                >
                  <strong>{a.name}</strong>
                  <small>
                    {
                      connectionStates[
                        view.statuses[a.id]?.state ?? 'disconnected'
                      ]
                    }{' '}
                    · {a.paired ? '已绑定' : '未绑定 QQ'}
                  </small>
                </button>
              ))}
            </aside>
            <div className="qq-panel">
              <QQBotEditor
                key={account?.id ?? 'new-' + draft}
                account={account}
                view={view}
                busy={busy}
                onDirtyChange={setDirty}
                onSave={async (input) => {
                  await perform(async () => {
                    const data = await api.save(input);
                    epoch.current++;
                    setView(data);
                    const saved = input.id
                      ? data.accounts.find((a) => a.id === input.id)
                      : data.accounts.find((a) => a.appId === input.appId);
                    if (saved) setSelected(saved.id);
                    setDirty(false);
                    setPair(undefined);
                    setNotice('设置已保存。连接成功后，请绑定你的 QQ。');
                  });
                }}
              />
              {account && (
                <section className="qq-section" aria-label="连接与绑定">
                  <header className="qq-heading">
                    <h3>
                      {status ? connectionStates[status.state] : '连接已断开'}
                    </h3>
                    <span>
                      {account.paired ? '已绑定你的 QQ' : '等待绑定 QQ'}
                    </span>
                  </header>
                  {status?.error && (
                    <p data-feedback="error" className="form-error">{status.error}</p>
                  )}
                  <p className="qq-hint">
                    AppSecret 由星丛加密保存，不交给伙伴。只有发送正确绑定口令的
                    QQ 可以使用这个连接；每个机器人分别绑定。
                  </p>
                  <div className="qq-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={
                        busy ||
                        dirty ||
                        !account.enabled ||
                        status?.state !== 'connected'
                      }
                      onClick={() => {
                        void perform(async () => {
                          setPair(await api.pair(account.id));
                        }).catch(() => undefined);
                      }}
                    >
                      生成绑定口令
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={
                        busy ||
                        dirty ||
                        !account.enabled ||
                        !view.backgroundEnabled
                      }
                      onClick={() => accountAction('reconnect')}
                    >
                      重新连接
                    </button>
                    {account.paired && (
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy || dirty}
                        onClick={() => accountAction('unpair')}
                      >
                        解除绑定
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy || dirty}
                      onClick={() =>
                        accountAction(account.enabled ? 'pause' : 'enable')
                      }
                    >
                      {account.enabled ? '暂停' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="text-button danger-text"
                      disabled={busy || dirty}
                      onClick={() => accountAction('remove')}
                    >
                      移除机器人
                    </button>
                  </div>
                  {pair && (
                    <div className="qq-pair">
                      <span>在机器人私聊发送：</span>
                      <code>/绑定 {pair.code}</code>
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText('/绑定 ' + pair.code)
                            .then(
                              () => setNotice('绑定口令已复制。'),
                              () => setError('复制失败，请手动复制绑定口令。'),
                            );
                        }}
                      >
                        复制口令
                      </button>
                      <small>
                        口令{' '}
                        {new Date(pair.expiresAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        到期，使用一次即失效，请勿分享。
                      </small>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
          {account && (
            <section className="qq-panel" aria-label="最近 QQ 消息">
              <header className="qq-heading">
                <h3>最近消息</h3>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  刷新状态
                </button>
              </header>
              {!view.jobs.some((j) => j.botId === account.id) && (
                <p className="qq-hint">绑定后，从 QQ 发一条文字消息试试。</p>
              )}
              {view.jobs
                .filter((j) => j.botId === account.id)
                .slice(0, 8)
                .map((j) => (
                  <div className="qq-job" key={j.id}>
                    <div>
                      <strong>{jobStates[j.state]}</strong>
                      <small>{new Date(j.createdAt).toLocaleString()}</small>
                      {j.error && <p data-feedback={feedbackToneForState(j.state, 'error')}>{j.error}</p>}
                    </div>
                    <div className="qq-actions">
                      {j.canSend && (
                        <button
                          className="secondary-button"
                          disabled={busy}
                          type="button"
                          onClick={() => jobAction(j.id, 'send_result')}
                        >
                          补发已有回复
                        </button>
                      )}
                      {j.state === 'uncertain' ? (
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() => jobAction(j.id, 'resolve')}
                        >
                          已核对，结束此条
                        </button>
                      ) : (
                        !['delivered', 'failed', 'cancelled'].includes(
                          j.state,
                        ) && (
                          <button
                            type="button"
                            className="text-button"
                            disabled={busy}
                            onClick={() => jobAction(j.id, 'cancel')}
                          >
                            停止
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
            </section>
          )}
        </>
      )}
      {confirm &&
        createPortal(
          <Modal
            title={confirm.title}
            description={confirm.description}
            initialFocusRef={cancelRef}
            onClose={() => setConfirm(undefined)}
          >
            <div className="modal-actions">
              <button
                ref={cancelRef}
                type="button"
                className="secondary-button"
                onClick={() => setConfirm(undefined)}
              >
                取消
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  const action = confirm.action;
                  setConfirm(undefined);
                  action();
                }}
              >
                确认
              </button>
            </div>
          </Modal>,
          document.body,
        )}
    </div>
  );
}
