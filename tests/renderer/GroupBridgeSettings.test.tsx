import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExistingThreadPartner } from '../../src/renderer/types/domain';
import type { GroupBridgeStatus } from '../../src/shared/groupBridge';
import { CapabilityConfigurationDetail } from '../../src/renderer/components/settings/CapabilityConfigurationDetail';

const partner: ExistingThreadPartner = { id: 'fixture-remote', sourceMode: 'existing_thread', serviceType: 'cyberboss_server', serviceUrl: 'https://server.tail-test.ts.net', threadId: 'fixture-native',
  publicIdentity: { displayName: '合成伙伴', introduction: '', expertise: '', mentionName: '合成伙伴' }, status: 'online', accent: '#fff', createdAt: new Date(0).toISOString(), isPrototype: false, configured: true, connectionLabel: '合成宿主', connectionStatus: 'connected' };
afterEach(() => { window.asteriumGroupBridge = undefined; });
function setup() {
  let status: GroupBridgeStatus = { configuration: { enabled: false, port: 17371, publicOrigin: '' }, running: false, connections: [], rooms: [{ roomId: 'fixture-room', name: '合成群聊', memberIds: [partner.id], archived: false }] };
  const issued = { connectionId: '00000001-0000-4000-8000-000000000001', key: 'fixture-one-time-key' };
  const api = {
    status: vi.fn(async () => structuredClone(status)),
    configure: vi.fn(async config => { status = { ...status, configuration: config, running: config.enabled }; return structuredClone(status); }),
    create: vi.fn(async () => { status.connections.push({ connectionId: issued.connectionId, partnerId: partner.id, revision: 1, enabled: true, revoked: false, scopes: [{ roomId: 'fixture-room', membershipGeneration: 1, afterSeq: 0 }], connected: false, recentJobs: [] }); return issued; }), update: vi.fn(async () => structuredClone(status)), resetKey: vi.fn(async () => issued), revoke: vi.fn(async () => structuredClone(status)), copy: vi.fn<(value: string) => Promise<void>>(async () => undefined),
  } satisfies NonNullable<Window['asteriumGroupBridge']>;
  window.asteriumGroupBridge = api;
  const dirty = vi.fn();
  const view = render(<CapabilityConfigurationDetail configuration={{ kind: 'studio-mcp' }} partners={[partner]} onDirtyChange={dirty} />);
  return { api, dirty, view, issued };
}
describe('group connection configuration from capability detail', () => {
  it('loads without opening a listener or generating a key and omits legacy controls', async () => {
    const { api } = setup();
    await screen.findByRole('button', { name: '保存服务设置' });
    await waitFor(() => expect(api.status).toHaveBeenCalledOnce());
    expect(api.configure).not.toHaveBeenCalled(); expect(api.create).not.toHaveBeenCalled();
    expect(screen.queryByText(/旧群聊|群聊自动唤醒|切回旧接法/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '生成连接 ID 和 Key' })).toBeDisabled();
  });
  it('explicitly selects a public group, copies connection configuration and hides the one-time key', async () => {
    const { api, dirty, issued } = setup();
    await waitFor(() => expect(screen.getByRole('button', { name: '保存服务设置' })).toBeEnabled());
    fireEvent.change(screen.getByRole('combobox', { name: '通用连接绑定伙伴' }), { target: { value: partner.id } });
    fireEvent.click(screen.getByRole('switch', { name: '授权群聊 合成群聊' }));
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: '生成连接 ID 和 Key' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(partner.id, ['fixture-room']));
    await screen.findByDisplayValue(issued.key);
    fireEvent.click(screen.getByRole('button', { name: '复制连接配置' }));
    await waitFor(() => expect(api.copy).toHaveBeenCalled());
    const config = JSON.parse(api.copy.mock.calls[0][0]);
    expect(config).toMatchObject({ protocolVersion: 1, connectionId: issued.connectionId, key: issued.key });
    expect(config.url).toContain('/group-bridge/v1');
    fireEvent.click(screen.getByRole('button', { name: '隐藏 Key' }));
    expect(screen.queryByDisplayValue(issued.key)).not.toBeInTheDocument();
  });
  it('retains an unsaved service draft after failure without presenting it as connected', async () => {
    const { api } = setup();
    await waitFor(() => expect(screen.getByRole('button', { name: '保存服务设置' })).toBeEnabled());
    api.configure.mockRejectedValueOnce(new Error('GROUP_BRIDGE_LISTEN_FAILED'));
    fireEvent.click(screen.getByRole('switch', { name: /开启群聊消息桥/ }));
    fireEvent.click(screen.getByRole('button', { name: '保存服务设置' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('switch', { name: /开启群聊消息桥/ })).toBeChecked();
    expect(screen.getByText('服务已关闭')).toBeInTheDocument();
    expect(screen.getByText(/群聊服务设置尚未保存/)).toBeInTheDocument();
  });
  it('does not reset or revoke a group credential before its scope confirmation', async () => {
    const { api } = setup();
    await waitFor(() => expect(screen.getByRole('button', { name: '保存服务设置' })).toBeEnabled());
    fireEvent.change(screen.getByRole('combobox', { name: '通用连接绑定伙伴' }), { target: { value: partner.id } });
    fireEvent.click(screen.getByRole('button', { name: '生成连接 ID 和 Key' }));
    fireEvent.click(await screen.findByRole('button', { name: '重置 Key' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('单聊工具凭据不受影响');
    expect(api.resetKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    fireEvent.click(screen.getByRole('button', { name: '撤销群聊连接' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('单聊工具和聊天记录不受影响');
    expect(api.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认撤销群聊连接' }));
    await waitFor(() => expect(api.revoke).toHaveBeenCalledOnce());
  });
});
