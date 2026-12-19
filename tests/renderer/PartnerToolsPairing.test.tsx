import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PartnerToolsPairing } from '../../src/renderer/components/settings/PartnerToolsPairing';
import { useGroupBridgeConnectionLabel } from '../../src/renderer/components/studio/useGroupBridgeConnectionLabel';
import type { ExistingThreadPartner } from '../../src/renderer/types/domain';
import type { PartnerToolsStatus } from '../../src/shared/partnerTools';

const partner: ExistingThreadPartner = { id: 'fixture-partner', sourceMode: 'existing_thread', serviceType: 'cyberboss_server', threadId: 'fixture-thread', serviceUrl: 'https://computer.tail-test.ts.net', publicIdentity: { displayName: '合成伙伴', mentionName: '合成伙伴', introduction: '', expertise: '' }, status: 'online', accent: '#aaa', createdAt: new Date(0).toISOString(), isPrototype: false, configured: true, connectionLabel: '合成连接', connectionStatus: 'connected' };
afterEach(() => { window.asteriumPartnerTools = undefined; window.asteriumGroupBridge = undefined; });
function api() {
  const value = { groupBridge: vi.fn(async () => ({ version: 1 as const, connectionId: '00000001-0000-4000-8000-000000000001', state: 'stopped' as const })), status: vi.fn(async (): Promise<PartnerToolsStatus> => ({ state: 'unpaired' })), pair: vi.fn(async (): Promise<PartnerToolsStatus> => ({ state: 'paired', credentialId: 'fixture-credential', requiresToolReload: false })), disconnect: vi.fn(async (): Promise<PartnerToolsStatus> => ({ state: 'unpaired' })) };
  window.asteriumPartnerTools = value;
  return value;
}
it('does not pair merely by opening partner management; supports explicit connection and confirmed disconnection', async () => {
  const service = api();
  render(<PartnerToolsPairing partner={partner} />);
  await waitFor(() => expect(service.status).toHaveBeenCalled());
  expect(service.pair).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '连接单聊工具' }));
  expect(await screen.findByText('工具已配对')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '断开工具配对' }));
  const dialog = await screen.findByRole('dialog');
  expect(service.disconnect).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: '断开工具配对' }));
  await waitFor(() => expect(service.disconnect).toHaveBeenCalledWith(partner.id));
});
it('tries the saved-partner choice once and keeps retry/manual options after an unsupported host', async () => {
  const service = api();
  service.pair.mockRejectedValueOnce(new Error("Error invoking remote method 'fixture-channel': Error: PARTNER_TOOLS_PAIRING_UNSUPPORTED"));
  const view = render(<PartnerToolsPairing partner={partner} autoConnect />);
  expect(await screen.findByText(/宿主尚未支持自动配对/)).toBeInTheDocument();
  view.rerender(<PartnerToolsPairing partner={partner} autoConnect />);
  expect(service.pair).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: '连接单聊工具' }));
  expect(await screen.findByText('工具已配对')).toBeInTheDocument();
});
it('reads only lightweight connection state while a group is waiting, and stops reading for native turns', async () => {
  const connectionState = vi.fn(async () => ({ enabled: true, connected: false }));
  const status = vi.fn();
  window.asteriumGroupBridge = { connectionState, status } as unknown as NonNullable<Window['asteriumGroupBridge']>;
  function Label({ waiting }: { waiting: boolean }) { return <span>{useGroupBridgeConnectionLabel('fixture-room', partner.id, waiting)}</span>; }
  const view = render(<Label waiting />);
  expect(await screen.findByText('群聊宿主未连接，消息已排队')).toBeInTheDocument();
  expect(status).not.toHaveBeenCalled();
  view.rerender(<Label waiting={false} />);
  expect(screen.queryByText('群聊宿主未连接，消息已排队')).not.toBeInTheDocument();
});
