import { useEffect, useRef, useState } from 'react';
import { STUDIO_MCP_DEFAULT_PORT, type StudioMcpStatus } from '../../../shared/studioMcp';
import type { Partner } from '../../types/domain';
import { SwitchInput } from '../ui/SwitchInput';
import { ConnectionActionConfirmation, type ConnectionAction } from './ConnectionActionConfirmation';
import { StudioMcpCredentials } from './StudioMcpCredentials';

export function StudioMcpSettings({ partners, mode = 'single', onOpenService, onDirtyChange }: {
  partners: Partner[];
  mode?: 'single' | 'legacy' | 'service';
  onOpenService?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const api = window.asteriumStudioMcp;
  const candidates = partners.filter(partner => !partner.isRemoved && !partner.isPrototype && partner.sourceMode === 'existing_thread');
  const [status, setStatus] = useState<StudioMcpStatus>();
  const [port, setPort] = useState(STUDIO_MCP_DEFAULT_PORT), [publicOrigin, setPublicOrigin] = useState('');
  const [automationManagementEnabled, setAutomationManagementEnabled] = useState(false);
  const [partnerId, setPartnerId] = useState('');
  const [issued, setIssued] = useState<{ partnerId: string; credentialId: string; token: string }>();
  const [copyResult, setCopyResult] = useState<'success' | 'failure'>();
  const [confirmation, setConfirmation] = useState<ConnectionAction>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const locked = useRef(false), single = mode === 'single';
  const configurationDirty = Boolean(status && (port !== status.configuration.port || publicOrigin !== status.configuration.publicOrigin
    || automationManagementEnabled !== Boolean(status.configuration.automationManagementEnabled)));
  const applyStatus = (value: StudioMcpStatus) => {
    setStatus(value); setPort(value.configuration.port); setPublicOrigin(value.configuration.publicOrigin);
    setAutomationManagementEnabled(Boolean(value.configuration.automationManagementEnabled));
  };
  useEffect(() => {
    let cancelled = false;
    void api?.status().then(value => { if (!cancelled) applyStatus(value); })
      .catch(() => { if (!cancelled) setError('MCP 工具服务状态暂时无法读取。'); });
    return () => { cancelled = true; };
  }, [api]);
  useEffect(() => { if (mode === 'service') onDirtyChange?.(configurationDirty); }, [configurationDirty, mode, onDirtyChange]);
  if (!api) return <p>请在星丛桌面应用中配置接回伙伴工具。</p>;
  async function perform(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try { await operation(); } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(code.includes('STUDIO_MCP_PRIVATE_ORIGIN_REQUIRED') ? '请填写没有路径的 Tailscale 私网 HTTPS 地址。'
        : code.includes('STUDIO_MCP_LISTEN_FAILED') ? '服务未能启动，请检查本地端口是否被占用。'
          : code.includes('PARTNER_TOOLS_BINDING_UNAVAILABLE') ? '请先打开此伙伴已连接的单聊，再生成单聊工具凭据。'
            : '操作未完成，请刷新状态后重试。');
    } finally { locked.current = false; setBusy(false); }
  }
  const selectedPartnerId = candidates.some(partner => partner.id === partnerId) ? partnerId : candidates[0]?.id ?? '';
  const configure = async (enabled: boolean) => applyStatus(await api.configure({ enabled, port, publicOrigin, automationManagementEnabled }));
  return <section className="form-section studio-mcp-settings connection-settings" aria-label={mode === 'service' ? 'MCP 工具服务设置' : single ? '单聊工具配置' : '旧群聊 MCP 凭据'}>
    <h3>{mode === 'service' ? 'MCP 工具服务' : single ? '接回伙伴的单聊工具' : '旧群聊 MCP 凭据'}</h3>
    <p>{mode === 'service' ? '此服务由单聊工具和旧群聊 MCP 共用。停用会同时影响这两项；新群聊连接使用独立服务。'
      : single ? '让接回伙伴在当前单聊交付文件、图片和 ZIP，或委派任务。凭据绑定此伙伴和这条单聊，正常更换原生线程后自动跟随；与群聊连接分开。'
        : '兼容旧群聊工具及外部自动化管理。新群聊与日常查群可改用同一份新桥配置；确认宿主已接入新查询适配后，再撤销旧凭据。单聊文件与委派不使用旧群聊凭据。'}</p>
    <div className="connection-service-status"><span>{status?.running ? 'MCP 工具服务已开启' : 'MCP 工具服务已关闭'}</span>
      {mode !== 'service' && <button className="text-button" type="button" onClick={onOpenService} disabled={!onOpenService || busy}>工具服务设置</button>}
    </div>
    {mode === 'service' ? <>
      <div className="group-bridge-field-grid">
        <label>MCP 本地服务端口<input type="number" min={1024} max={65535} value={port} disabled={busy} onChange={event => setPort(Number(event.target.value))} /></label>
        <label>MCP 私网 HTTPS 地址<input type="url" value={publicOrigin} disabled={busy} placeholder="https://设备名.网络名.ts.net" onChange={event => setPublicOrigin(event.target.value.trim().replace(/\/$/u, ''))} /></label>
      </div>
      <small>只填写 HTTPS 域名，不加路径或端口。单聊工具使用 /partner-tools，旧群聊使用 /mcp；两条私网转发均需指向此本地端口。</small>
      <label className="group-bridge-room-choice"><span>允许外部伙伴管理自己的自动化<small>每次变更仍需确认；不改变目录或群聊权限。</small></span><SwitchInput checked={automationManagementEnabled} disabled={busy} onChange={event => setAutomationManagementEnabled(event.target.checked)} /></label>
      <div className="studio-mcp-actions">
        <button className="secondary-button" type="button" disabled={busy || !status} onClick={() => {
          if (!status?.running) void perform(() => configure(true));
          else setConfirmation({ title: '停用共用的 MCP 工具服务？', description: '单聊文件交付、委派和旧群聊 MCP 将暂时不可用。已有凭据会保留，新群聊连接不受影响。', confirmLabel: '确认停用共用服务', run: () => configure(false) });
        }}>{status?.running ? '停用 MCP 工具服务' : '开启 MCP 工具服务'}</button>
        <button className="secondary-button" type="button" disabled={busy || !status} onClick={() => void perform(() => configure(Boolean(status?.running)))}>保存工具服务设置</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void perform(async () => { setStatus(await api.status()); })}>刷新工具服务状态</button>
      </div>
      {configurationDirty && <small role="status">服务设置尚未保存；当前运行状态以上方提示为准。</small>}
      <small>此处不会自动配置私网转发，也不会生成或撤销任何伙伴凭据。手动停用状态会保留到下次启动。</small>
    </> : <>
      {!status?.running && <p className="connection-notice">生成凭据不会开启服务。请在“工具服务设置”中开启共用的 MCP 工具服务。</p>}
      {single ? <label>单聊工具配置地址（Origin）<input readOnly value={status?.configuration.publicOrigin ?? ''} placeholder="尚未配置私网地址" /></label>
        : <label>旧群聊 MCP 地址<input readOnly value={status?.configuration.publicOrigin ? `${status.configuration.publicOrigin}/mcp` : ''} placeholder="尚未配置私网地址" /></label>}
      <label>{single ? '单聊工具绑定伙伴' : '旧群聊绑定伙伴'}<select disabled={busy || !candidates.length} value={selectedPartnerId} onChange={event => setPartnerId(event.target.value)}>
        {!candidates.length && <option value="">请先接回一个现有伙伴</option>}{candidates.map(partner => <option key={partner.id} value={partner.id}>{partner.publicIdentity.displayName}</option>)}
      </select></label>
      {single && <small>先在星丛打开这位伙伴已连接的单聊，再生成凭据。正常更换原生线程后，继续使用同一份凭据。</small>}
      <button className="secondary-button connection-primary-action" type="button" disabled={busy || !status || !selectedPartnerId} onClick={() => void perform(async () => {
        const value = single ? await api.issueCredential(selectedPartnerId, 'single') : await api.issueCredential(selectedPartnerId);
        setCopyResult(undefined); setIssued({ partnerId: value.credential.partnerId, credentialId: value.credential.credentialId, token: value.token }); setStatus(await api.status());
      })}>{single ? '生成单聊工具凭据' : '生成旧群聊凭据'}</button>
      {issued && <div className="studio-mcp-issued">
        <label>{single ? '单聊工具凭据（仅显示一次）' : '旧群聊凭据（仅显示一次）'}<input type="password" readOnly value={issued.token} /></label>
        <small>{single ? '此凭据用于当前单聊的文件交付与委派，不是群聊 Key。' : '此凭据用于旧群聊 MCP，不是单聊工具凭据或新群聊 Key。'} 复制到对应宿主的受保护配置；离开页面后不再显示。</small>
        <div className="studio-mcp-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void perform(async () => {
            setCopyResult(undefined);
            try { await api.copyCredential(issued.token); setCopyResult('success'); } catch { setCopyResult('failure'); }
          })}>复制{single ? '单聊工具' : '旧群聊'}凭据</button>
          <button className="text-button" type="button" disabled={busy} onClick={() => setIssued(undefined)}>隐藏凭据</button>
          {copyResult && <small data-feedback={copyResult === 'success' ? 'success' : 'error'} role={copyResult === 'success' ? 'status' : 'alert'}>{copyResult === 'success' ? '已复制' : '复制失败，请重试'}</small>}
        </div>
      </div>}
      <StudioMcpCredentials credentials={status?.credentials ?? []} partners={partners} single={single} busy={busy} onRevoke={(credential, name) => setConfirmation({
        title: `撤销${name}的${single ? '单聊工具' : '旧群聊'}凭据？`,
        description: single ? '此凭据将立即失效，使用它的单聊文件交付与委派会不可用。需要重新生成并更新宿主配置；群聊连接不受影响。' : '此凭据将立即失效，使用它的旧群聊 MCP 会不可用。单聊工具和新群聊连接不受影响。',
        confirmLabel: single ? '确认撤销单聊工具凭据' : '确认撤销旧群聊凭据',
        run: async () => { setStatus(await api.revokeCredential(credential.credentialId)); if (issued?.credentialId === credential.credentialId) setIssued(undefined); },
      })} />
    </>}
    {status?.error && <p data-feedback="error" role="alert" className="form-error">MCP 工具服务启动失败，请在工具服务设置中检查端口。</p>}
    {error && !confirmation && <p data-feedback="error" role="alert" className="form-error">{error}</p>}
    <ConnectionActionConfirmation action={confirmation} busy={busy} error={error} onCancel={() => setConfirmation(undefined)} onConfirm={() => void perform(async () => { await confirmation!.run(); setConfirmation(undefined); })} />
  </section>;
}
