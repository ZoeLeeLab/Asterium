import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioMcpSettings } from '../../src/renderer/components/settings/StudioMcpSettings';
import type { ExistingThreadPartner } from '../../src/renderer/types/domain';
import type { StudioMcpStatus, StudioMcpCredential } from '../../src/shared/studioMcp';

const partner: ExistingThreadPartner = { id: 'fixture-external', sourceMode: 'existing_thread', serviceType: 'cyberboss_server', serviceUrl: 'https://host.example.test', threadId: 'fixture-thread', publicIdentity: { displayName: '合成伙伴', introduction: '', expertise: '', mentionName: '合成伙伴' }, status: 'online', accent: '#fff', createdAt: new Date(0).toISOString(), isPrototype: false, configured: true, connectionLabel: '合成连接', connectionStatus: 'connected' };
const single = { credentialId: 'fixture-single', partnerId: partner.id, createdAt: '', singleChat: { conversationId: 'fixture-chat', threadId: 'fixture-thread' } };
const group = { credentialId: 'fixture-group', partnerId: partner.id, createdAt: '' };
afterEach(() => { window.asteriumStudioMcp = undefined; });
function setup(mode: 'single' | 'legacy' | 'service' = 'single', credentials: StudioMcpCredential[] = []) {
  let status: StudioMcpStatus = { running: false, configuration: { enabled: false, port: 17361, publicOrigin: '' }, credentials };
  const api = {
    status: vi.fn(async () => structuredClone(status)),
    configure: vi.fn(async configuration => { status = { ...status, configuration, running: configuration.enabled }; return structuredClone(status); }),
    issueCredential: vi.fn(async (partnerId: string, scope?: 'single') => { const credential = { credentialId: 'fixture-new', partnerId, createdAt: '', ...(scope === 'single' ? { singleChat: single.singleChat } : {}) }; status.credentials.push(credential); return { credential, token: 'fixture-one-time-secret' }; }),
    copyCredential: vi.fn<(token: string) => Promise<void>>(async () => {}),
    revokeCredential: vi.fn(async id => { status.credentials = status.credentials.map(item => item.credentialId === id ? { ...item, revokedAt: new Date().toISOString() } : item); return structuredClone(status); }),
  } satisfies NonNullable<Window['asteriumStudioMcp']>;
  window.asteriumStudioMcp = api;
  const openService = vi.fn(), dirty = vi.fn();
  const view = render(<StudioMcpSettings mode={mode} partners={[partner, { ...partner, id: 'removed', isRemoved: true }]} onOpenService={openService} onDirtyChange={dirty} />);
  return { api, openService, dirty, view };
}

describe('external tools with separate scopes', () => {
  it('does nothing on entry and exposes only single tools on the single page', async () => {
    const { api, openService } = setup('single', [single, group]);
    const generate = screen.getByRole('button', { name: '生成单聊工具凭据' }); await waitFor(() => expect(generate).toBeEnabled());
    expect(api.configure).not.toHaveBeenCalled(); expect(api.issueCredential).not.toHaveBeenCalled(); expect(api.revokeCredential).not.toHaveBeenCalled();
    expect(screen.getAllByRole('option')).toHaveLength(1); expect(screen.queryByRole('button', { name: '生成旧群聊凭据' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('撤销旧群聊凭据 fixture-group')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '工具服务设置' })); expect(openService).toHaveBeenCalledOnce();
    fireEvent.click(generate); await screen.findByLabelText('单聊工具凭据（仅显示一次）'); expect(api.issueCredential).toHaveBeenCalledWith(partner.id, 'single');
  });
  it('does not expose single credentials or a shared-service stop in legacy groups', async () => {
    const { api } = setup('legacy', [single, group]); const generate = screen.getByRole('button', { name: '生成旧群聊凭据' }); await waitFor(() => expect(generate).toBeEnabled());
    expect(screen.queryByRole('button', { name: /生成单聊|停用/ })).not.toBeInTheDocument(); expect(screen.queryByLabelText('撤销单聊工具凭据 fixture-single')).not.toBeInTheDocument();
    fireEvent.click(generate); await screen.findByLabelText('旧群聊凭据（仅显示一次）'); expect(api.issueCredential).toHaveBeenCalledWith(partner.id);
  });
  it('retains an issued secret after failed copy, prevents duplicate clicks, and forgets it on leaving', async () => {
    const { api, view } = setup(); const generate = screen.getByRole('button', { name: '生成单聊工具凭据' }); await waitFor(() => expect(generate).toBeEnabled()); fireEvent.click(generate);
    const secret = await screen.findByLabelText('单聊工具凭据（仅显示一次）'); expect(secret).toHaveAttribute('type', 'password'); expect(JSON.stringify(localStorage)).not.toContain('fixture-one-time-secret');
    let finish!: () => void; api.copyCredential.mockRejectedValueOnce(new Error('clipboard unavailable')).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const copy = screen.getByRole('button', { name: '复制单聊工具凭据' }); fireEvent.click(copy); expect(await screen.findByRole('alert')).toHaveTextContent('复制失败'); expect(secret).toHaveValue('fixture-one-time-secret');
    fireEvent.click(copy); expect(screen.getByRole('button', { name: '隐藏凭据' })).toBeDisabled(); await act(async () => finish()); expect(await screen.findByRole('status')).toHaveTextContent('已复制');
    view.unmount(); render(<StudioMcpSettings partners={[partner]} />); expect(screen.queryByLabelText('单聊工具凭据（仅显示一次）')).not.toBeInTheDocument();
  });
  it.each(['single', 'legacy'] as const)('confirms the actual %s credential scope and leaves the other scope untouched', async mode => {
    const { api } = setup(mode, [single, group]); const label = mode === 'single' ? '单聊工具' : '旧群聊', id = mode === 'single' ? single.credentialId : group.credentialId;
    const revoke = await screen.findByLabelText(`撤销${label}凭据 ${id}`); fireEvent.click(revoke); let dialog = await screen.findByRole('dialog'); expect(dialog).toHaveTextContent(mode === 'single' ? '文件交付与委派' : '单聊工具和新群聊连接不受影响'); expect(api.revokeCredential).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' })); expect(api.revokeCredential).not.toHaveBeenCalled(); fireEvent.click(revoke); dialog = await screen.findByRole('dialog'); fireEvent.click(within(dialog).getByRole('button', { name: `确认撤销${label}凭据` }));
    await waitFor(() => expect(api.revokeCredential).toHaveBeenCalledExactlyOnceWith(id)); expect(await screen.findByText(`已撤销的${label}凭据（1）`)).toBeInTheDocument();
  });
  it('keeps failed service drafts and requires confirmation to stop the shared service', async () => {
    const { api, dirty } = setup('service'); const start = screen.getByRole('button', { name: '开启 MCP 工具服务' }); await waitFor(() => expect(start).toBeEnabled());
    fireEvent.change(screen.getByLabelText('MCP 私网 HTTPS 地址'), { target: { value: 'https://computer.tail-test.ts.net/' } }); expect(dirty).toHaveBeenLastCalledWith(true);
    api.configure.mockRejectedValueOnce(new Error('STUDIO_MCP_LISTEN_FAILED')); fireEvent.click(start); expect(await screen.findByRole('alert')).toHaveTextContent('端口'); expect(screen.getByText('MCP 工具服务已关闭')).toBeInTheDocument();
    fireEvent.click(start); await screen.findByText('MCP 工具服务已开启'); expect(dirty).toHaveBeenLastCalledWith(false);
    expect(api.configure).toHaveBeenLastCalledWith({ enabled: true, port: 17361, publicOrigin: 'https://computer.tail-test.ts.net', automationManagementEnabled: false });
    api.configure.mockClear(); fireEvent.click(screen.getByRole('button', { name: '停用 MCP 工具服务' })); const dialog = await screen.findByRole('dialog'); expect(dialog).toHaveTextContent('单聊文件交付、委派和旧群聊'); expect(api.configure).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认停用共用服务' })); await waitFor(() => expect(api.configure).toHaveBeenCalledWith(expect.objectContaining({ enabled: false })));
  });
  it('keeps the newly issued secret visible when revoking an older credential for the same partner', async () => {
    const { api } = setup('single', [single]);
    const generate = screen.getByRole('button', { name: '生成单聊工具凭据' }); await waitFor(() => expect(generate).toBeEnabled()); fireEvent.click(generate);
    const secret = await screen.findByLabelText('单聊工具凭据（仅显示一次）');
    fireEvent.click(screen.getByLabelText('撤销单聊工具凭据 fixture-single'));
    fireEvent.click(await screen.findByRole('button', { name: '确认撤销单聊工具凭据' }));
    await waitFor(() => expect(api.revokeCredential).toHaveBeenCalledWith('fixture-single'));
    expect(secret).toHaveValue('fixture-one-time-secret');
  });
});
