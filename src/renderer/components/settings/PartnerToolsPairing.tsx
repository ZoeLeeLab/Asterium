import { useEffect, useRef, useState } from 'react';
import type { PartnerToolsStatus } from '../../../shared/partnerTools';
import type { Partner } from '../../types/domain';
import { StudioMcpSettings } from './StudioMcpSettings';
import { ConnectionActionConfirmation, type ConnectionAction } from './ConnectionActionConfirmation';

const messages: Record<string, string> = {
  PARTNER_TOOLS_PAIRING_UNSUPPORTED: '伙伴已保存；宿主尚未支持自动配对，可先使用手动配置。',
  PARTNER_TOOLS_SERVICE_REQUIRED: '请先在手动配置的工具服务设置中开启服务，并保存私网 HTTPS 地址。',
  PARTNER_TOOLS_HOST_FILE_ROOT_REQUIRED: '请先由宿主设置允许交付的文件目录，再重试配对。',
  PARTNER_TOOLS_HOST_ALREADY_PAIRED: '宿主已有其他配对，请先在原连接解除配对。',
  PARTNER_TOOLS_DISCONNECT_REQUIRED: '宿主地址已变化，请先断开原工具配对，再连接新宿主。',
  PARTNER_TOOLS_BINDING_UNAVAILABLE: '主对话尚未保存完成，请稍后重试；伙伴无需重新添加。',
  PARTNER_TOOLS_BINDING_CHANGED: '单聊线程仍在同步，请稍后重试；无需重新添加伙伴。',
};
export function PartnerToolsPairing({ partner, autoConnect = false, onDirtyChange }: { partner: Partner; autoConnect?: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const api = window.asteriumPartnerTools;
  const [status, setStatus] = useState<PartnerToolsStatus>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [manual, setManual] = useState<'single' | 'service'>();
  const [serviceDirty, setServiceDirty] = useState(false);
  const [confirmation, setConfirmation] = useState<ConnectionAction>();
  const started = useRef(false), locked = useRef(false);
  useEffect(() => { onDirtyChange?.(serviceDirty); return () => onDirtyChange?.(false); }, [onDirtyChange, serviceDirty]);
  useEffect(() => {
    if (!api) return;
    let current = true;
    void api.status(partner.id).then(value => { if (current) setStatus(value); }).catch(() => { if (current) setError('暂时无法读取工具配对状态。'); });
    return () => { current = false; };
  }, [api, partner.id]);
  async function connect() {
    if (!api || locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try { setStatus(await api.pair(partner.id)); }
    catch (cause) { const code = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : ''; setError(messages[code] ?? '工具配对未完成，普通聊天仍可使用。请检查连接后重试。'); }
    finally { locked.current = false; setBusy(false); }
  }
  useEffect(() => {
    if (!autoConnect || !api || started.current) return;
    started.current = true;
    void connect();
    // One explicit choice on the saved-partner success page, never a focus hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnect, api, partner.id]);
  if (!api) return null;
  function changeManual(next?: 'single' | 'service') {
    const run = async () => { setManual(next); setServiceDirty(false); };
    if (serviceDirty) setConfirmation({ title: '放弃尚未保存的工具服务设置？', description: '当前运行配置不会改变。', confirmLabel: '放弃草稿', run });
    else void run();
  }
  return <section className="form-section partner-tools-pairing" aria-label="伙伴单聊工具">
    <h3>单聊工具</h3>
    <p>连接文件、图片交付与委派工具。自动化管理可在工具服务设置中开启。正常更换原生线程后继续使用同一份配对，不改变伙伴的原生配置。</p>
    <p role="status">{busy ? '正在配对…' : status?.state === 'paired' ? '工具已配对' : status?.state === 'revoked' ? '工具凭据已撤销' : status?.state === 'pending' ? '工具配对待完成' : '尚未自动配对'}</p>
    {status?.requiresToolReload && <p data-feedback="warning">宿主已保存配置，需要宿主完成工具重载后才能调用；不需要更换原生线程。</p>}
    <div className="studio-mcp-actions">
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void connect()}>{status?.state === 'paired' ? '重新核对配对' : '连接单聊工具'}</button>
      {status?.credentialId && <button type="button" className="text-button" disabled={busy} onClick={() => {
        setConfirmation({ title: '断开这份单聊工具配对？', description: '通过此配对的文件交付、委派和自动化管理将不可用，普通聊天与群聊不受影响。', confirmLabel: '断开工具配对', run: async () => { setStatus(await api.disconnect(partner.id)); } });
      }}>断开工具配对</button>}
      <button type="button" className="text-button" disabled={busy} onClick={() => changeManual(manual ? undefined : 'single')}>{manual ? '收起手动配置' : '手动配置'}</button>
    </div>
    {error && <p role="status" data-feedback="warning">{error}</p>}
    {manual && <><p>手动凭据与自动配对分开列出；未自动配对不代表已有手动凭据失效。</p>{manual === 'service' && <button type="button" className="text-button" onClick={() => changeManual('single')}>返回此伙伴的单聊工具</button>}<StudioMcpSettings partners={[partner]} mode={manual} onDirtyChange={setServiceDirty} onOpenService={() => changeManual('service')} /></>}
    <ConnectionActionConfirmation action={confirmation} busy={busy} error={error} onCancel={() => setConfirmation(undefined)} onConfirm={() => {
      if (locked.current) return;
      locked.current = true; setBusy(true); setError('');
      void confirmation!.run().then(() => setConfirmation(undefined)).catch(() => { setError('操作未完成，请核对配对状态后重试。'); void api.status(partner.id).then(setStatus).catch(() => undefined); }).finally(() => { locked.current = false; setBusy(false); });
    }} />
  </section>;
}
