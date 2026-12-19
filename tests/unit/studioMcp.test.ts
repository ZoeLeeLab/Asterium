// @vitest-environment node
import { testRm as rm } from '../helpers/autoTest.mjs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ExternalPartnerTools } from '../../src/main/runtime/ExternalPartnerTools';
import { StudioRoomStore } from '../../src/main/studio/StudioRoomStore';
import { StudioMcpAccessStore } from '../../src/main/studio/StudioMcpAccessStore';
import { StudioMcpHost } from '../../src/main/studio/StudioMcpHost';

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => { for (const dispose of disposers.splice(0).reverse()) await dispose(); });
const room = { roomId: 'public-room', projectId: 'project-one', name: '公开讨论', memberIds: ['chuan', 'other'] };

async function setup(automaticPort = false) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'asterium-mcp-'));
  disposers.push(() => rm(directory, { recursive: true, force: true }));
  const accessFile = path.join(directory, 'access.json');
  const roomsFile = path.join(directory, 'rooms.json');
  const access = automaticPort ? new StudioMcpAccessStore(accessFile, 0, true) : new StudioMcpAccessStore(accessFile);
  const rooms = new StudioRoomStore(roomsFile);
  await rooms.syncRoom(room);
  await rooms.syncRoom({ ...room, roomId: 'private-room', name: '另一个群', memberIds: ['other'] });
  const partners = new Set(['chuan', 'other']);
  const service = (id: string) => partners.has(id);
  const host = new StudioMcpHost(access, service);
  const attach = (listener: StudioMcpHost) => {
    listener.partnerTools = new ExternalPartnerTools({
      currentThread: () => 'thread',
      history: { readMetadata: async () => ({ partnerId: 'chuan', sessionId: 'thread' }) },
      catalog: { allPartners: () => [] },
    } as unknown as ConstructorParameters<typeof ExternalPartnerTools>[0]);
  };
  attach(host);
  disposers.push(() => host.dispose());
  const issued = await access.issue('chuan', { conversationId: 'chat', threadId: 'thread' });
  const port = automaticPort ? 0 : await freePort();
  const configuration = { enabled: true, port, publicOrigin: 'https://computer.tail-test.ts.net' };
  const status = await host.configure(configuration);
  return { accessFile, roomsFile, directory, access, rooms, attach, service, host, issued, configuration, partners,
    endpoint: `http://127.0.0.1:${status.configuration.port}/partner-tools`, scope: { roomId: room.roomId, membershipGeneration: 1 } };
}

async function freePort() {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('TEST_PORT_UNAVAILABLE');
  const port = address.port;
  await new Promise<void>((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

describe('Studio MCP HTTP and authority', () => {
  it('allocates distinct OS ports for automatic-test hosts and authenticates at the actual port', async () => {
    const first = await setup(true), second = await setup(true);
    expect(first.endpoint).not.toBe(second.endpoint);
    expect((await first.host.status()).configuration.port).toBeGreaterThan(1023);
    expect((await first.access.snapshot()).configuration.port).toBe(0);
    expect((await fetch(first.endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + first.issued.token, 'Content-Type': 'application/json' }, body: '{"action":"list"}' })).status).toBe(200);
    const regular = new StudioMcpAccessStore(path.join(first.directory, 'regular.json'));
    expect(() => regular.configure({ enabled: true, port: 0, publicOrigin: '' })).toThrow('STUDIO_MCP_CONFIGURATION_INVALID');
  });

  it('rejects historical group credentials, removed partners and retired routes', async () => {
    const s = await setup();
    const headers = { Authorization: 'Bearer ' + s.issued.token };
    s.partners.delete('chuan');
    expect((await fetch(s.endpoint, { method: 'POST', headers })).status).toBe(401);
    s.partners.add('chuan');
    const file = JSON.parse(await readFile(s.accessFile, 'utf8'));
    delete file.credentials[0].singleChat;
    await writeFile(s.accessFile, JSON.stringify(file));
    const reloaded = new StudioMcpAccessStore(s.accessFile);
    expect((await reloaded.snapshot()).credentials).toEqual([]);
    await expect(reloaded.authenticate(s.issued.token)).rejects.toThrow('STUDIO_MCP_UNAUTHORIZED');
    for (const route of ['/mcp', '/wake/events', '/wake/events?afterEventId=0']) {
      expect((await fetch(new URL(route, s.endpoint), { headers, method: route === '/mcp' ? 'POST' : 'GET' })).status).toBe(404);
    }
    expect((await fetch(s.endpoint, { method: 'POST', headers })).status).toBe(401);
  });

  it('validates host/origin and method before dispatch and closes the listener on stop', async () => {
    const s = await setup();
    const headers = { Authorization: `Bearer ${s.issued.token}`, 'Content-Type': 'application/json' };
    expect((await fetch(s.endpoint, { method: 'POST', headers: { ...headers, Origin: 'https://evil.example' }, body: '{}' })).status).toBe(403);
    const maliciousHostStatus = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(s.endpoint, { method: 'POST', headers: { ...headers, Host: 'evil.example' } }, (response) => {
        response.resume(); response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject); request.end('{}');
    });
    expect(maliciousHostStatus).toBe(403);
    expect((await fetch(s.endpoint)).status).toBe(405);
    expect((await fetch(s.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(401);
    await s.host.configure({ ...s.configuration, enabled: false });
    expect((await s.host.status()).running).toBe(false);
    await expect(fetch(s.endpoint)).rejects.toThrow();
  });

  it('never permits a public bare HTTP origin or arbitrary HTTPS host', async () => {
    const s = await setup();
    for (const publicOrigin of ['http://0.0.0.0', 'https://public.example', 'https://computer.example.invalid/path', 'https://user:pass@computer.example.invalid']) {
      await expect(async () => s.host.configure({ ...s.configuration, publicOrigin })).rejects.toThrow('STUDIO_MCP_PRIVATE_ORIGIN_REQUIRED');
    }
    expect((await s.host.status()).running).toBe(true);
  });

  it('bounds HTTP requests and body size without dispatching model work', async () => {
    const s = await setup();
    const headers = { Authorization: `Bearer ${s.issued.token}`, 'Content-Type': 'application/json' };
    const large = await fetch(s.endpoint, { method: 'POST', headers, body: 'x'.repeat(512 * 1024 + 1) });
    expect(large.status).toBe(413); await large.arrayBuffer();
    let limited = false;
    for (let i = 0; i < 120; i++) {
      const response = await fetch(s.endpoint, { method: 'POST', headers, body: '{}' });
      await response.arrayBuffer();
      if (response.status === 429) { expect(response.headers.get('Retry-After')).toBe('60'); limited = true; break; }
    }
    expect(limited).toBe(true);
    expect((await s.rooms.getRoom(room.roomId))?.messages).toHaveLength(0);
  });

  it('leaves the service stopped after a port conflict and can be explicitly started again', async () => {
    const s = await setup();
    const occupied = createServer();
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', resolve));
    disposers.push(() => new Promise<void>((resolve) => occupied.close(() => resolve())));
    const address = occupied.address();
    if (!address || typeof address === 'string') throw new Error('TEST_PORT_UNAVAILABLE');
    await expect(s.host.configure({ ...s.configuration, port: address.port })).rejects.toThrow('STUDIO_MCP_LISTEN_FAILED');
    expect(await s.host.status()).toMatchObject({ running: false, configuration: { enabled: true }, error: 'STUDIO_MCP_LISTEN_FAILED' });
    await s.host.configure(s.configuration);
    expect((await s.host.status()).running).toBe(true);
  });

  it('restores the saved listener and credentials once on restart, and respects a later manual stop', async () => {
    const s = await setup(); await s.host.dispose();
    const restored = new StudioMcpHost(s.access, s.service); disposers.push(() => restored.dispose());
    s.attach(restored);
    await Promise.all([restored.restore(), restored.restore()]);
    expect(await restored.status()).toMatchObject({ running: true, configuration: s.configuration });
    expect((await fetch(s.endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + s.issued.token, 'Content-Type': 'application/json' }, body: '{"action":"list"}' })).status).toBe(200);
    await restored.configure({ ...s.configuration, enabled: false }); await restored.dispose();
    const stopped = new StudioMcpHost(s.access, s.service); disposers.push(() => stopped.dispose());
    expect((await stopped.restore()).running).toBe(false);
    expect((await s.access.snapshot()).configuration.enabled).toBe(false);
  });

  it('preserves enabled intent after startup failure, stays stopped after the port is freed, and allows a manual retry', async () => {
    const s = await setup(); await s.host.dispose();
    const occupied = createServer(); await new Promise<void>((resolve) => occupied.listen(s.configuration.port, '127.0.0.1', resolve));
    disposers.push(() => new Promise<void>((resolve) => occupied.close(() => resolve())));
    const restored = new StudioMcpHost(s.access, s.service); disposers.push(() => restored.dispose());
    await expect(restored.restore()).rejects.toThrow('STUDIO_MCP_LISTEN_FAILED');
    await new Promise<void>((resolve) => occupied.close(() => resolve()));
    await expect(restored.restore()).rejects.toThrow('STUDIO_MCP_LISTEN_FAILED');
    expect(await restored.status()).toMatchObject({ running: false, configuration: { enabled: true }, error: 'STUDIO_MCP_LISTEN_FAILED' });
    expect(await restored.configure(s.configuration)).toMatchObject({ running: true });
  });
});
