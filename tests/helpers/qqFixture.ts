import { mkdtemp } from 'node:fs/promises';
import { testRm as rm } from './autoTest.mjs';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import { QQAccountStore } from '../../src/main/qq/QQAccountStore';
import { QQJobStore, type QQJob } from '../../src/main/qq/QQJobStore';
import type { QQExecutionPort } from '../../src/main/qq/QQRuntimeBridge';
import { QQService } from '../../src/main/qq/QQService';
import type {
  QQTransport,
  QQInbound,
  QQConnection,
} from '../../src/main/qq/QQTransport';
import {
  CredentialStore,
  QQ_CREDENTIAL_PREFIX,
} from '../../src/main/security/CredentialStore';

export const qqTarget = {
  partnerId: 'synthetic-partner',
  conversationId: 'synthetic-chat',
  sourceMode: 'api_partner' as const,
  nativeThreadId: 'synthetic-thread',
  bindingGeneration: 1,
  workspaceSignature: 'a'.repeat(64),
};
export const qqInput = () => ({
  name: '合成机器人',
  appId: '111111111',
  secret: 'synthetic-qq-secret',
  enabled: true,
  target: { ...qqTarget },
});
export const qqMessage = (
  id: string,
  content: string,
  senderId = 'synthetic-owner',
): QQInbound => ({
  messageId: id,
  senderId,
  kind: 'c2c',
  content,
  timestamp: new Date().toISOString(),
  hasAttachments: false,
});
export async function qqFixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-qq-unit-'));
  const vault = new CredentialStore(path.join(root, 'credentials.json'), {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('synthetic:' + s),
    decryptString: (b) => b.toString().slice('synthetic:'.length),
  });
  const accounts = new QQAccountStore(
    path.join(root, 'accounts.json'),
    vault.forNamespace(QQ_CREDENTIAL_PREFIX),
  );
  const jobs = new QQJobStore(path.join(root, 'jobs.sqlite'));
  const connections: Parameters<QQTransport['connect']>[0][] = [];
  const send = vi.fn<QQConnection['send']>(async () => undefined),
    stop = vi.fn(async () => undefined);
  const transport: QQTransport = {
    connect: vi.fn(async (input) => {
      connections.push(input);
      input.status('connected');
      return { send, stop };
    }),
  };
  const launch = vi.fn<QQExecutionPort['launch']>(async (j: QQJob) => ({
    state: 'completed' as const,
    text: '合成回复',
    runId: 'synthetic-run-' + j.id,
  }));
  const publish = vi.fn(async () => undefined);
  let available: 'ready' | 'busy' | 'unavailable' = 'ready',
    background = true,
    targets = [
      { target: qqTarget, label: '合成伙伴 · 合成对话', available: true },
    ];
  const service = new QQService(accounts, jobs, transport, {
    targets: async () => targets,
    available: async () => available,
    backgroundEnabled: () => background,
    execution: () => ({ launch, publish }),
  });
  return {
    root,
    vault,
    accounts,
    jobs,
    service,
    send,
    stop,
    launch,
    publish,
    transport,
    connections,
    availability: (v: typeof available) => {
      available = v;
    },
    background: (v: boolean) => {
      background = v;
    },
    targets: (v: typeof targets) => {
      targets = v;
    },
    async bind() {
      const a = (await service.save(qqInput())).accounts[0],
        p = await service.pair(a.id);
      await connections[0].receive(
        qqMessage('synthetic-binding', '/绑定 ' + p.code),
      );
      send.mockClear();
      return (await service.get()).accounts[0];
    },
    async close() {
      await service.dispose();
      await rm(root, { recursive: true, force: true });
    },
  };
}
