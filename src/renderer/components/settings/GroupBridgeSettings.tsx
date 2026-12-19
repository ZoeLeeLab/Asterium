import { useEffect, useRef, useState } from 'react';
import type { GroupBridgeConfiguration, GroupBridgeStatus } from '../../../shared/groupBridge';
import type { Partner } from '../../types/domain';
import { SwitchInput } from '../ui/SwitchInput';
import { ConnectionActionConfirmation, type ConnectionAction } from './ConnectionActionConfirmation';

const stateNames: Record<string, string> = { queued: '等待领取', accepted: '宿主已接收', running: '执行中', waiting_host: '等待宿主确认', unknown: '结果待确认', result_received: '正在写回', completed: '已完成', failed: '失败', cancelled: '已停止接收，远端可能仍在执行' };
export function GroupBridgeSettings({ partners, onDirtyChange }: { partners: Partner[]; onDirtyChange: (dirty: boolean) => void }) {
  const api = window.asteriumGroupBridge;
  const [status, setStatus] = useState<GroupBridgeStatus>();
  const [configuration, setConfiguration] = useState<GroupBridgeConfiguration>({ enabled: false, port: 17371, publicOrigin: '' });
  const [partnerId, setPartnerId] = useState('');
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<string>();
  const [issued, setIssued] = useState<{ connectionId: string; key: string }>();
  const [confirmation, setConfirmation] = useState<ConnectionAction>();
  const [hostStates, setHostStates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  const locked = useRef(false);
  const configurationDirty = Boolean(status && JSON.stringify(configuration) !== JSON.stringify(status.configuration));
  const old = status?.connections.find(c => c.connectionId === editing);
  const connectionDirty = editing ? JSON.stringify([...roomIds].sort()) !== JSON.stringify(old?.scopes.map(s => s.roomId).sort()) : Boolean(partnerId || roomIds.length);
  useEffect(() => { onDirtyChange(configurationDirty || connectionDirty); }, [configurationDirty, connectionDirty, onDirtyChange]);
  useEffect(() => {
    let current = true;
    void api?.status().then(value => { if (current) { setStatus(value); setConfiguration(value.configuration); } }).catch(() => { if (current) setError('暂时无法读取群聊连接。'); });
    return () => { current = false; };
  }, [api]);
  if (!api) return null;
  const candidates = partners.filter(p => !p.isRemoved && !p.isPrototype && p.sourceMode === 'existing_thread');
  const eligibleRooms = status?.rooms.filter(room => !room.archived && room.memberIds.includes(partnerId)) ?? [];
  const savedConfiguration = status?.configuration ?? configuration;
  const endpoint = (savedConfiguration.publicOrigin || `http://127.0.0.1:${savedConfiguration.port}`) + '/group-bridge/v1';
  const perform = async (action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); setCopied(false);
    try { await action(); }
    catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(code.includes('ROUND_ACTIVE') ? '群聊仍有活动轮次，请先结束后再更换接法。'
        : code.includes('DUPLICATE_ROOM') ? '此伙伴在该群已有连接，请编辑原连接。'
          : code.includes('PRIVATE_ORIGIN') ? '请填写没有路径的 Tailscale 私网 HTTPS 地址。'
            : code.includes('LISTEN_FAILED') ? '服务未能启动，请检查端口是否被占用；旧 MCP 与单聊工具不受影响。'
              : code.includes('HOST_CONTROL_UNSUPPORTED') ? '宿主尚未提供连接恢复接口，请由宿主维护者升级适配；无需重置 Key。'
                : '操作未完成，请刷新状态并检查配置。');
    } finally { locked.current = false; setBusy(false); }
  };
  return <section className="form-section group-bridge-settings" aria-label="群聊通用连接">
    <h3>群聊连接</h3>
    <p>把接回伙伴加入所选群聊，每个群使用独立线程。结果自动回到原群；不改变日常单聊。宿主登记配套查询工具后，日常单聊也可用同一连接查阅授权群，无需旧群聊凭据。</p>
    <div className="group-bridge-field-grid">
      <label>本地服务端口<input aria-label="本地服务端口" type="number" min={1024} max={65535} value={configuration.port} disabled={busy} onChange={e => setConfiguration({ ...configuration, port: Number(e.target.value) })} /><small>通常保留默认值；私网转发需指向此端口。</small></label>
      <label>私网 HTTPS 地址<input aria-label="私网 HTTPS 地址" type="url" placeholder="https://设备名.网络名.ts.net" value={configuration.publicOrigin} disabled={busy} onChange={e => setConfiguration({ ...configuration, publicOrigin: e.target.value.trim().replace(/\/$/u, '') })} /><small>只填 HTTPS 域名，不加路径或端口；下方自动生成完整地址。</small></label>
    </div>
    <label className="group-bridge-room-choice"><span>开启群聊消息桥<small>随星丛后台运行；跨设备需手动配置私网转发到此端口。</small></span><SwitchInput checked={configuration.enabled} disabled={busy} onChange={e => setConfiguration({ ...configuration, enabled: e.target.checked })} /></label>
    <div className="studio-mcp-actions">
      <button type="button" className="secondary-button" disabled={busy || !status} onClick={() => void perform(async () => { const next = await api.configure(configuration); setStatus(next); setConfiguration(next.configuration); })}>保存服务设置</button>
      <button type="button" className="text-button" disabled={busy} onClick={() => void perform(async () => { setStatus(await api.status()); })}>刷新连接状态</button>
      <span role="status">{status?.running ? '服务已开启' : '服务已关闭'}{status?.error ? ' · 启动失败' : ''}</span>
    </div>
    {configurationDirty && <p className="connection-notice" role="status">群聊服务设置尚未保存；当前实际状态：{status?.running ? '服务已开启' : '服务已关闭'}。保存后才会生效。</p>}
    <label>连接地址<input readOnly value={endpoint} /></label>
    <small>此地址根据已保存的服务设置生成。地址和连接 ID 是连接标识，不是密码；Key 是密钥，请勿公开完整连接配置。</small>
    {!configuration.publicOrigin && <small>当前地址仅限本机。外部宿主需要能够访问你的私网地址；本页面不会自动修改网络设置。</small>}
    <div className="group-bridge-field-grid">
      <label>绑定已有伙伴<select aria-label="通用连接绑定伙伴" value={partnerId} disabled={busy || Boolean(editing)} onChange={e => { setPartnerId(e.target.value); setRoomIds([]); }}><option value="">选择接回伙伴</option>{candidates.map(p => <option key={p.id} value={p.id}>{p.publicIdentity.displayName}</option>)}</select></label>
      <div><strong>{editing ? '编辑授权群聊' : '新建群聊连接'}</strong><p>先把伙伴加入目标群，再选择授权。以后新增群只需编辑原连接授权，ID 和 Key 不变。</p></div>
    </div>
    <div className="group-bridge-room-list">
      {eligibleRooms.map(room => <label className="group-bridge-room-choice" key={room.roomId}><span>{room.name}</span><SwitchInput aria-label={`授权群聊 ${room.name}`} disabled={busy} checked={roomIds.includes(room.roomId)} onChange={e => setRoomIds(e.target.checked ? [...roomIds, room.roomId] : roomIds.filter(id => id !== room.roomId))} /></label>)}
      {partnerId && !eligibleRooms.length && <small>请先将这位伙伴加入目标群聊。</small>}
    </div>
    <div className="studio-mcp-actions">
      <button type="button" className="secondary-button" disabled={busy || !partnerId || !status} onClick={() => void perform(async () => {
        if (editing) setStatus(await api.update(editing, roomIds, old?.enabled ?? true));
        else { setIssued(await api.create(partnerId, roomIds)); setStatus(await api.status()); }
        setEditing(undefined); setPartnerId(''); setRoomIds([]);
      })}>{editing ? '保存授权群聊' : '生成连接 ID 和 Key'}</button>
      {(editing || partnerId) && <button type="button" className="text-button" disabled={busy} onClick={() => { setEditing(undefined); setPartnerId(''); setRoomIds([]); }}>取消编辑</button>}
    </div>
    {issued && <div className="studio-mcp-issued">
      <label>连接 ID<input readOnly value={issued.connectionId} /></label><label>Key（仅显示一次）<input type="password" readOnly value={issued.key} /></label>
      <div className="studio-mcp-actions"><button type="button" className="secondary-button" disabled={busy || configurationDirty} onClick={() => void perform(async () => {
        await api.copy(JSON.stringify({ protocolVersion: 1, url: endpoint, connectionId: issued.connectionId, key: issued.key }, null, 2)); setCopied(true);
      })}>复制连接配置</button><button type="button" className="text-button" onClick={() => setIssued(undefined)}>隐藏 Key</button>{copied && <small role="status">已复制</small>}</div>
      <small>只交给对应宿主的连接配置，勿放入聊天、人设或提示词。离开页面后不再显示。</small>
      {configurationDirty && <small>请先保存服务设置，再复制连接配置。</small>}
    </div>}
    <div className="group-bridge-connections">{status?.connections.map(connection => <article className="form-section" key={connection.connectionId}>
      <header className="group-bridge-room-choice"><strong>{partners.find(p => p.id === connection.partnerId)?.publicIdentity.displayName ?? '已移除伙伴'}</strong><span>{connection.revoked ? '已撤销' : !connection.enabled ? '已停用' : connection.connected ? '已连接' : '等待宿主连接'}</span></header>
      <small>已授权 {connection.scopes.length} 个群 · 此连接只用于群聊</small>
      {hostStates[connection.connectionId] && <p role="status">宿主连接程序：{hostStates[connection.connectionId]}</p>}
      <details><summary>查看连接 ID</summary><code className="connection-identifier">{connection.connectionId}</code></details>
      {!connection.revoked && <label className="group-bridge-room-choice"><span>启用此连接</span><SwitchInput aria-label={`启用连接 ${connection.connectionId}`} checked={connection.enabled} disabled={busy || connectionDirty} onChange={e => void perform(async () => { setStatus(await api.update(connection.connectionId, connection.scopes.map(s => s.roomId), e.target.checked)); })} /></label>}
      {connection.recentJobs.map(job => <p key={job.jobId}>{status.rooms.find(room => room.roomId === job.roomId)?.name ?? '已删除群聊'} · {stateNames[job.state] ?? job.state}</p>)}
      <div className="studio-mcp-actions">
        {!connection.revoked && window.asteriumPartnerTools?.groupBridge && <><button type="button" className="text-button" disabled={busy} onClick={() => void perform(async () => {
          const value = await window.asteriumPartnerTools!.groupBridge(connection.partnerId, connection.connectionId);
          const labels = { starting: '正在连接', connected: '已握手', disconnected: '断线重连中', unauthorized: '鉴权失败，已停止', unknown: '任务结果待确认', stopped: '已停止' };
          setHostStates(current => ({ ...current, [connection.connectionId]: labels[value.state] }));
          setStatus(await api.status());
        })}>检查宿主连接</button><button type="button" className="text-button" disabled={busy} onClick={() => setConfirmation({ title: '恢复宿主的群聊连接？', description: '将请求宿主使用原配置重新连接，可能继续领取已排队的群消息。已经接收的任务不重新执行，不重置 Key，也不切换日常线程。', confirmLabel: '恢复群聊连接', run: async () => {
          const value = await window.asteriumPartnerTools!.groupBridge(connection.partnerId, connection.connectionId, 'reconnect');
          setHostStates(current => ({ ...current, [connection.connectionId]: value.state === 'connected' ? '已握手' : '已请求恢复，请稍后检查连接' }));
          setStatus(await api.status());
        } })}>恢复宿主连接</button></>}
        {!connection.revoked && <><button type="button" className="text-button" disabled={busy || connectionDirty} onClick={() => { setEditing(connection.connectionId); setPartnerId(connection.partnerId); setRoomIds(connection.scopes.map(s => s.roomId)); }}>编辑授权</button>
          <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmation({ title: '重置这条群聊连接的 Key？', description: '旧 Key 会立即失效，活动任务将停止接收。需要复制新配置并更新对应宿主。单聊工具凭据不受影响。', confirmLabel: '确认重置群聊 Key', run: async () => { setIssued(await api.resetKey(connection.connectionId)); setStatus(await api.status()); } })}>重置 Key</button>
          <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmation({ title: '撤销这条群聊连接？', description: '此连接的所有授权群将停止接收任务与回复，Key 立即失效。单聊工具和聊天记录不受影响；远端执行不一定同时停止。', confirmLabel: '确认撤销群聊连接', run: async () => { setStatus(await api.revoke(connection.connectionId)); if (issued?.connectionId === connection.connectionId) setIssued(undefined); } })}>撤销群聊连接</button></>}
        {connection.scopes.length > 0 && <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmation({ title: '将这些群切回旧接法？', description: '会清除此连接的群授权并停用连接。需要另外配置旧群聊 MCP 与唤醒，已有消息不会删除，也不会自动补跑旧历史。单聊工具不受影响。', confirmLabel: '确认切回旧接法', run: async () => { setStatus(await api.update(connection.connectionId, [], false)); } })}>切回旧接法</button>}
      </div>
    </article>)}</div>
    <small>首版传递文字和附件元信息；审批在宿主原前端处理。停止接收回复不代表远端工具已停止。</small>
    {error && !confirmation && <p data-feedback="error" role="alert" className="form-error">{error}</p>}
    <ConnectionActionConfirmation action={confirmation} busy={busy} error={error} onCancel={() => setConfirmation(undefined)} onConfirm={() => void perform(async () => { await confirmation!.run(); setConfirmation(undefined); })} />
  </section>;
}
