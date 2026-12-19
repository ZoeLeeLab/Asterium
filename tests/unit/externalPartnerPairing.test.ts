// @vitest-environment node
import path from 'node:path';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { autoTestOutput } from '../helpers/autoTest.mjs';
import { ExternalPartnerPairingService } from '../../src/main/runtime/ExternalPartnerPairingService';
import { StudioMcpAccessStore } from '../../src/main/studio/StudioMcpAccessStore';
import type { PartnerToolsHostStatus } from '../../src/shared/partnerTools';
const require = createRequire(import.meta.url);
const { PartnerToolsHost } = require('../../tools/external-partner/partner-tools-host.cjs');
const { GroupBridgeHostControl } = require('../../tools/external-partner/group-bridge-host-control.cjs');

async function fixture() {
  const root = autoTestOutput();
  const access = new StudioMcpAccessStore(path.join(root, 'access.json'));
  await access.configure({ enabled: true, port: 17361, publicOrigin: 'https://computer.tail-test.ts.net' });
  let threadId = 'fixture-native-a';
  const secrets = new Map<string, string>([['host-login', 'synthetic-secret']]);
  let ref = 0;
  const credentials = { get: async (id: string) => secrets.get(id), save: async (secret: string) => { const id = 'fixture-secret-' + ++ref; secrets.set(id, secret); return id; }, delete: async (id: string) => { secrets.delete(id); } };
  const host = new PartnerToolsHost({ configFile: path.join(root, 'remote', 'config.json'), fileRoot: root, registerTools: vi.fn(async () => ({ requiresToolReload: false })), unregisterTools: vi.fn() });
  const client = { groupBridgeControl: vi.fn(async () => ({ version: 1 as const, connectionId: '00000001-0000-4000-8000-000000000001', state: 'stopped' as const })), checkSession: vi.fn(async () => ({ threadId })), partnerToolsPairing: vi.fn(async (value?: { version: 1; pairingId: string; origin: string; token: string }, removeId?: string): Promise<PartnerToolsHostStatus> => {
    const reply = await host.handle({ authenticated: true, method: removeId ? 'DELETE' : value ? 'POST' : 'GET', body: value, pairingId: removeId });
    if (reply.status !== 200) throw new Error('PARTNER_TOOLS_PAIRING_FAILED');
    return reply.body;
  }) };
  const service = new ExternalPartnerPairingService(path.join(root, 'pairings.json'), { access, credentials, host: { status: async () => ({ ...await access.snapshot(), running: true }) },
    connection: () => ({ serviceUrl: 'https://server.tail-test.ts.net', threadId, credentialRef: 'host-login' }),
    bind: async () => ({ conversationId: 'fixture-chat', threadId }), client: () => client });
  return { root, access, host, client, service, secrets, rollover: () => { threadId = 'fixture-native-b'; } };
}

it('pairs only after host verification, retains the same key across rollover and never returns secrets', async () => {
  const f = await fixture();
  const paired = await f.service.pair('fixture-partner');
  expect(paired).toMatchObject({ state: 'paired', requiresToolReload: false });
  const first = JSON.parse(await readFile(path.join(f.root, 'remote', 'config.json'), 'utf8'));
  f.rollover();
  expect((await f.service.pair('fixture-partner')).credentialId).toBe(paired.credentialId);
  const second = JSON.parse(await readFile(path.join(f.root, 'remote', 'config.json'), 'utf8'));
  expect(second.token).toBe(first.token);
  expect((await f.access.snapshot()).credentials).toHaveLength(1);
  expect(JSON.stringify(paired)).not.toContain(first.token);
  expect(await readFile(path.join(f.root, 'pairings.json'), 'utf8')).not.toContain(first.token);
  await f.service.disconnect('fixture-partner');
  expect((await f.access.snapshot()).credentials[0].revokedAt).toBeTruthy();
  expect((await f.host.status()).pairingId).toBeUndefined();
  expect(await f.service.status('fixture-partner')).toEqual({ state: 'unpaired' });
});

it('does not issue credentials for an unsupported host and keeps an uncertain pairing retryable', async () => {
  const f = await fixture();
  f.client.partnerToolsPairing.mockRejectedValueOnce(new Error('PARTNER_TOOLS_PAIRING_UNSUPPORTED'));
  await expect(f.service.pair('fixture-partner')).rejects.toThrow('PARTNER_TOOLS_PAIRING_UNSUPPORTED');
  expect((await f.access.snapshot()).credentials).toHaveLength(0);
  f.host.registerTools.mockRejectedValueOnce(new Error('synthetic internal path'));
  await expect(f.service.pair('fixture-partner')).rejects.toThrow();
  expect((await f.service.status('fixture-partner')).state).toBe('pending');
  const id = (await f.access.snapshot()).credentials[0].credentialId;
  expect((await f.service.pair('fixture-partner')).credentialId).toBe(id);
  expect((await f.access.snapshot()).credentials).toHaveLength(1);
});

it('the host requires existing authentication, preserves its file root and refuses takeover by another pairing', async () => {
  const f = await fixture();
  expect((await f.host.handle({ method: 'POST', authenticated: false })).status).toBe(401);
  await f.service.pair('fixture-partner');
  const saved = JSON.parse(await readFile(path.join(f.root, 'remote', 'config.json'), 'utf8'));
  const value = { version: 1, pairingId: '00000001-0000-4000-8000-000000000001', origin: 'https://computer.tail-test.ts.net', token: 'asterium_' + 'a'.repeat(43) };
  expect((await f.host.handle({ method: 'POST', authenticated: true, body: { ...value, fileRoot: '/forbidden' } })).status).toBe(400);
  expect((await f.host.handle({ method: 'POST', authenticated: true, body: value })).status).toBe(409);
  expect((await f.host.handle({ method: 'DELETE', authenticated: true, pairingId: value.pairingId })).status).toBe(409);
  expect(saved.fileRoot).toBe(f.root);
});

it('requires an explicit matching recovery after auth failure and never restarts an active loop', async () => {
  const connectionId = '00000001-0000-4000-8000-000000000001';
  let count = 0;
  const control = new GroupBridgeHostControl({ connectionId, createConnector: ({ onStatus }: { onStatus: (state: string) => void }) => ({
    run: async (signal: AbortSignal) => {
      count++;
      if (count === 1) throw new Error('GROUP_BRIDGE_UNAUTHORIZED');
      onStatus('connected');
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }) });
  control.start();
  await vi.waitFor(() => expect(control.status().state).toBe('unauthorized'));
  expect(count).toBe(1);
  expect((await control.handle({ authenticated: false, method: 'POST', connectionId, body: { action: 'reconnect', connectionId } })).status).toBe(401);
  expect((await control.handle({ authenticated: true, method: 'POST', connectionId: 'wrong', body: { action: 'reconnect', connectionId } })).status).toBe(409);
  const request = { authenticated: true, method: 'POST', connectionId, body: { action: 'reconnect', connectionId } };
  await control.handle(request);
  await vi.waitFor(() => expect(control.status().state).toBe('connected'));
  await control.handle(request);
  expect(count).toBe(2);
  await control.close();
});
