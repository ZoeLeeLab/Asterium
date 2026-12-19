import type { PartnerProfileSeed } from '../../src/shared/agentProtocol';
import { createInterface } from 'node:readline';
import { spawnTestProcess } from '../helpers/autoTest.mjs';
// @vitest-environment node
import { testRm as rm } from '../helpers/autoTest.mjs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GroupBridgeAccessStore } from '../../src/main/studio/GroupBridgeAccessStore';
import { GroupBridgeJobStore } from '../../src/main/studio/GroupBridgeJobStore';
import { GroupBridgeService } from '../../src/main/studio/GroupBridgeService';
import { GroupBridgeHost } from '../../src/main/studio/GroupBridgeHost';
import { GroupBridgeConnector } from '../../src/main/studio/GroupBridgeConnector';
import { GroupQueryService } from '../../src/main/studio/GroupQueryService';
import { StudioRoomStore } from '../../src/main/studio/StudioRoomStore';
import { ProjectMutationCoordinator } from '../../src/main/project/ProjectMutationCoordinator';
import type { GroupBridgePublicJob } from '../../src/shared/groupBridge';
import { StudioMcpAccessStore } from '../../src/main/studio/StudioMcpAccessStore';
import { StudioRuntimeCatalog } from '../../src/main/studio/StudioRuntimeCatalog';
import { StudioOrchestrator } from '../../src/main/studio/StudioOrchestrator';
import { vi } from 'vitest';

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const metadata = (roomId = 'fixture-room') => ({ roomId, projectId: 'fixture-project', name: roomId, memberIds: ['fixture-remote', 'fixture-local'] });
async function fixture(skipHello = false) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'asterium-group-bridge-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'rooms.json');
  const rooms = new StudioRoomStore(file);
  await rooms.syncRoom(metadata());
  await rooms.syncRoom(metadata('fixture-room-two'));
  await rooms.syncRoom({ ...metadata('fixture-private'), memberIds: ['fixture-local'] });
  const projects = new ProjectMutationCoordinator();
  const identity = (id: string) => ['fixture-remote', 'fixture-local', 'fixture-unconnected'].includes(id) ? { sourceMode: id === 'fixture-local' ? 'local_cli' : 'existing_thread', displayName: id } : undefined;
  const query = new GroupQueryService(rooms, projects, identity);
  const access = new GroupBridgeAccessStore(path.join(directory, 'access.json'), 0, true);
  const jobs = new GroupBridgeJobStore(path.join(directory, 'jobs.sqlite'));
  let partnersReady = true;
  const service = new GroupBridgeService(access, jobs, query, rooms, projects, identity, () => partnersReady);
  const host = new GroupBridgeHost(service);
  cleanup.push(() => host.dispose());
  await service.ready;
  const issued = await service.create('fixture-remote', ['fixture-room', 'fixture-room-two']);
  const status = await host.configure({ enabled: true, port: 0, publicOrigin: '' });
  const url = `http://127.0.0.1:${status.configuration.port}/group-bridge/v1`;
  const headers = { Authorization: `Bearer ${issued.key}`, 'X-Asterium-Connection-Id': issued.connectionId, 'X-Asterium-Instance-Id': 'fixture-consumer', 'Content-Type': 'application/json' };
  async function request(route: string, value?: object, overrides?: Record<string, string>) {
    const response = await fetch(url + route, { method: value ? 'POST' : 'GET', headers: { ...headers, ...overrides }, ...(value ? { body: JSON.stringify(value) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  if (!skipHello) await request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: true, cancellation: false, recovery: false } });
  let counter = 0;
  async function enqueue(roomId = 'fixture-room') {
    const snapshot = await rooms.startRound({ room: metadata(roomId), messageId: `fixture-user-${++counter}`, content: '合成群聊任务', authorId: 'fixture-user', speakerQueue: ['fixture-remote'] });
    await service.start(snapshot);
    const offered = await request('/jobs?waitMs=0');
    return offered.body.job as GroupBridgePublicJob;
  }
  async function accept(job: GroupBridgePublicJob) { return (await request(`/jobs/${job.jobId}/accept`, {})).body.job as GroupBridgePublicJob; }
  return { directory, file, rooms, projects, query, access, jobs, service, host, issued, url, request, enqueue, accept, setPartnersReady: (ready: boolean) => { partnersReady = ready; } };
}

describe('group bridge real HTTP and durable state', () => {
  it('registers daily query MCP tools using the same new bridge key with no extra consumer', async () => {
    const f = await fixture(true);
    const configFile = path.join(f.directory, 'query-config.json');
    await writeFile(configFile, JSON.stringify({ url: f.url, ...f.issued }));
    const child = spawnTestProcess(process.execPath, [path.resolve('tools/external-partner/asterium-group-query.cjs')], {
      stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ASTERIUM_GROUP_BRIDGE_CONFIG: configFile },
    });
    const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
    let id = 0;
    const rpc = async (method: string, params?: object) => { child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n'); return JSON.parse((await lines.next()).value!).result; };
    try {
      expect((await rpc('tools/list')).tools.map((t: { name: string }) => t.name)).toEqual(['asterium_list_rooms', 'asterium_read_history']);
      const list = await rpc('tools/call', { name: 'asterium_list_rooms', arguments: {} });
      expect(list.structuredContent.rooms).toHaveLength(2);
      expect((await f.host.status()).connections[0].connected).toBe(false);
      expect((await rpc('tools/call', { name: 'asterium_read_history', arguments: { roomId: 'fixture-private', membershipGeneration: 1 } })).isError).toBe(true);
      await f.access.revoke(f.issued.connectionId);
      expect((await rpc('tools/call', { name: 'asterium_list_rooms', arguments: {} })).isError).toBe(true);
    } finally { child.stdin?.end(); await lines.return?.(); }
  });
  it('lets daily query tools reuse group scopes without a consumer handshake or claiming a task', async () => {
    const f = await fixture(true);
    const headers = { 'X-Asterium-Instance-Id': '' };
    expect((await f.request('/query/rooms', undefined, headers)).body.rooms).toHaveLength(2);
    expect((await f.request('/query/history', { roomId: 'fixture-private', membershipGeneration: 1 }, headers)).status).toBe(400);
    expect((await f.host.status()).connections[0].connected).toBe(false);
    expect((await f.request('/recover', undefined, headers)).status).not.toBe(200);
    await f.access.revoke(f.issued.connectionId);
    expect((await f.request('/query/rooms', undefined, headers)).status).toBe(401);
  });

  it('returns retryable startup status only for valid keys, and still rejects revoked keys', async () => {
    const f = await fixture(true);
    f.setPartnersReady(false);
    expect(await f.request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: true } })).toMatchObject({ status: 503, body: { error: 'GROUP_BRIDGE_PARTNERS_NOT_READY' } });
    expect((await f.request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: true } }, { Authorization: 'Bearer group_' + 'z'.repeat(43) })).status).toBe(401);
    f.setPartnersReady(true);
    expect((await f.request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: true } })).status).toBe(200);
    await f.access.revoke(f.issued.connectionId);
    expect((await f.request('/rooms')).status).toBe(401);
  });

  it('automatically handshakes once the valid connection partner catalog finishes loading', async () => {
    const f = await fixture(true);
    f.setPartnersReady(false);
    const state = vi.fn((value: string) => { if (value === 'disconnected') f.setPartnersReady(true); });
    const controller = new AbortController();
    const connector = new GroupBridgeConnector({ url: f.url, ...f.issued, stateFile: path.join(f.directory, 'startup-connector.json'), onStatus: state }, { run: vi.fn() });
    const loop = connector.run(controller.signal);
    try { await vi.waitFor(() => expect(state).toHaveBeenCalledWith('connected'), { timeout: 4000 }); }
    finally { controller.abort(); await loop; }
  });
  it('publishes a queued task only after its room authority is bound', async () => {
    const f = await fixture();
    let release!: () => void;
    let entered!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const marking = new Promise<void>(resolve => { entered = resolve; });
    const mark = f.rooms.markBridgeTurn.bind(f.rooms);
    vi.spyOn(f.rooms, 'markBridgeTurn').mockImplementation(async (...args) => {
      entered();
      await blocked;
      return mark(...args);
    });
    const snapshot = await f.rooms.startRound({ room: metadata(), messageId: 'fixture-publication-race', content: '合成投递并发测试', authorId: 'fixture-user', speakerQueue: ['fixture-remote'] });
    const starting = f.service.start(snapshot);
    try {
      await marking;
      const connection = f.service.authenticate(f.issued.connectionId, f.issued.key);
      expect(await f.service.offer(connection)).toBeUndefined();
      expect(await f.jobs.list(connection.connectionId)).toHaveLength(0);
    } finally {
      release();
      await starting;
    }
    const offered = (await f.request('/jobs?waitMs=0')).body.job;
    expect(offered).toMatchObject({ state: 'queued', roomId: 'fixture-room' });
  });

  it('lists authorized public groups with compact identities and never exposes another group', async () => {
    const f = await fixture();
    const listed = await f.query.listRooms('fixture-remote');
    expect(listed.rooms.map(room => room.roomId).sort()).toEqual(['fixture-room', 'fixture-room-two']);
    expect(listed.rooms[0].members[0]).toMatchObject({ displayName: 'fixture-remote', sourceMode: 'existing_thread' });
    expect(JSON.stringify(listed)).not.toMatch(/avatar|keyHash|group_[A-Za-z0-9_-]{43}/);
    await expect(f.query.history('fixture-remote', { roomId: 'fixture-private', membershipGeneration: 1 })).rejects.toThrow('STUDIO_MEMBERSHIP_REQUIRED');
    expect((await f.request('/history', { roomId: 'fixture-private', membershipGeneration: 1 })).status).toBe(400);
  });

  it('requires independent bridge credentials, native session isolation, and one consumer', async () => {
    const f = await fixture();
    expect((await f.request('/rooms', undefined, { Authorization: 'Bearer invalid' })).status).toBe(401);
    expect((await f.request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: false } })).status).toBe(400);
    expect((await f.request('/hello', { protocolVersion: 1, capabilities: { isolatedSessions: true } }, { 'X-Asterium-Instance-Id': 'other-consumer' })).status).toBe(409);
    expect((await readFile(path.join(f.directory, 'access.json'), 'utf8')).includes(f.issued.key)).toBe(false);
    expect((await f.request('/rooms', undefined, { Origin: 'https://invalid.example' })).status).toBe(403);
  });

  it('distinguishes offered/accepted/completed and commits a duplicate result only once', async () => {
    const f = await fixture(), offered = await f.enqueue();
    expect(offered.state).toBe('queued'); expect(offered.claimToken).toBeUndefined();
    const first = await f.request(`/jobs/${offered.jobId}/accept`, {});
    expect(first.body.fresh).toBe(true);
    expect((await f.request(`/jobs/${offered.jobId}/accept`, {})).body.fresh).toBe(false);
    const accepted = first.body.job as GroupBridgePublicJob;
    await f.request(`/jobs/${offered.jobId}/status`, { claimToken: accepted.claimToken, state: 'waiting_host', nativeThreadId: 'fixture-native-thread' });
    expect((await f.rooms.getRoom(offered.roomId))!.activeRound!.members[0].bridgeMessage).toContain('宿主确认');
    const result = { claimToken: accepted.claimToken, result: { outcome: 'reply', text: '合成完成回复' } };
    expect((await f.request(`/jobs/${offered.jobId}/result`, result)).body).toEqual({ ok: true, state: 'completed' });
    expect((await f.request(`/jobs/${offered.jobId}/result`, result)).status).toBe(200);
    expect((await f.request(`/jobs/${offered.jobId}/result`, { ...result, result: { outcome: 'reply', text: '不同内容' } })).status).toBe(409);
    const room = (await f.rooms.getRoom(offered.roomId))!;
    expect(room.messages.filter(m => m.content === '合成完成回复')).toHaveLength(1);
    expect(room.cursors[0].processedThroughSeq).toBe(offered.inputThroughSeq);
    expect(room.activeRound!.state).toBe('completed');
  });

  it('keeps a separate stable native thread for each group and rejects silent thread replacement', async () => {
    const f = await fixture();
    const one = await f.accept(await f.enqueue());
    await f.request(`/jobs/${one.jobId}/status`, { claimToken: one.claimToken, state: 'running', nativeThreadId: 'native-one' });
    await f.request(`/jobs/${one.jobId}/result`, { claimToken: one.claimToken, result: { outcome: 'reply', text: '第一群完成' } });
    const two = await f.accept(await f.enqueue('fixture-room-two'));
    expect(two.sessionKey).not.toBe(one.sessionKey);
    await f.request(`/jobs/${two.jobId}/status`, { claimToken: two.claimToken, state: 'running', nativeThreadId: 'native-two' });
    const again = await f.accept(await f.enqueue());
    expect(again.sessionKey).toBe(one.sessionKey); expect(again.nativeThreadId).toBe('native-one');
    expect((await f.request(`/jobs/${again.jobId}/status`, { claimToken: again.claimToken, state: 'running', nativeThreadId: 'different-thread' })).status).toBe(409);
  });

  it('stops queued and accepted work, refuses late replies and preserves the transcript', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    await f.rooms.cancelRound(job.roomId);
    await f.service.observe((await f.rooms.getRoom(job.roomId))!);
    const reply = await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: { outcome: 'reply', text: '不应出现的迟到回复' } });
    expect(reply.status).toBe(409);
    expect((await f.rooms.getRoom(job.roomId))!.messages.some(m => m.content.includes('迟到'))).toBe(false);
    expect((await f.request(`/jobs/${job.jobId}`)).body.job.state).toBe('cancelled');
  });

  it('does not accept an empty reply or a PASS when explicitly mentioned', async () => {
    const f = await fixture();
    await f.rooms.setSettings('fixture-room', { speakingMode: 'selected_partners', selectedPartnerIds: ['fixture-remote'], discussionProtectionEnabled: true });
    const job = await f.accept(await f.enqueue());
    expect((await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: { outcome: 'reply', text: '' } })).status).toBe(400);
    expect((await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: { outcome: 'pass' } })).body.state).toBe('failed');
    expect((await f.rooms.getRoom(job.roomId))!.activeRound!.state).toBe('failed');
  });

  it('allows a legal PASS, idempotent after a later round, without inventing a visible reply', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    const result = { claimToken: job.claimToken, result: { outcome: 'pass' } };
    expect((await f.request(`/jobs/${job.jobId}/result`, result)).body.state).toBe('completed');
    await f.enqueue();
    expect((await f.request(`/jobs/${job.jobId}/result`, result)).status).toBe(200);
    expect((await f.rooms.getRoom(job.roomId))!.messages.filter(m => m.authorType === 'partner')).toHaveLength(0);
  });

  it('revokes the bridge key without falling back to legacy wake or revoking single-chat tools', async () => {
    const f = await fixture();
    const singleAccess = new StudioMcpAccessStore(path.join(f.directory, 'legacy-access.json'));
    await singleAccess.configure({ enabled: true, port: 17361, publicOrigin: '' });
    const single = await singleAccess.issue('fixture-remote', { conversationId: 'fixture-single', threadId: 'fixture-single-native' });
    await f.service.revoke(f.issued.connectionId);
    expect(f.service.owns('fixture-room', 'fixture-remote')).toBe(true);
    expect((await f.request('/rooms')).status).toBe(401);
    expect((await singleAccess.authenticate(single.token)).singleChat?.threadId).toBe('fixture-single-native');
    await f.service.update(f.issued.connectionId, [], false);
    expect(f.service.owns('fixture-room', 'fixture-remote')).toBe(false);
  });

  it('blocks active transport switching and removes payloads when the group is deleted', async () => {
    const f = await fixture(), job = await f.enqueue();
    await expect(f.service.update(f.issued.connectionId, [], false)).rejects.toThrow('GROUP_BRIDGE_ROUND_ACTIVE');
    await f.rooms.cancelRound(job.roomId);
    await f.rooms.removeRoom(job.roomId);
    expect(await f.jobs.get(job.jobId)).toBeUndefined();
    expect((await f.request(`/jobs/${job.jobId}`)).status).toBe(404);
  });

  it('recovers accepted tasks as unknown without offering them again', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    await f.jobs.recover();
    expect((await f.request('/jobs?waitMs=0')).body.job).toBeNull();
    expect((await f.request('/recover')).body.jobs).toEqual([expect.objectContaining({ jobId: job.jobId, state: 'unknown' })]);
    const restartedRooms = new StudioRoomStore(f.file);
    const recovered = await restartedRooms.syncRoom(metadata());
    expect(recovered.activeRound!.members[0].bridgeState).toBe('unknown');
    expect(recovered.activeRound!.members[0].state).toBe('running');
  });

  it('does not revive a removed member key after rejoining and blocks archived bridge reads', async () => {
    const f = await fixture();
    await f.rooms.syncRoom({ ...metadata(), memberIds: ['fixture-local'] });
    await f.rooms.syncRoom(metadata());
    const directory = await f.request('/rooms');
    expect(directory.body.rooms.map((room: { roomId: string }) => room.roomId)).not.toContain('fixture-room');
    expect((await f.request('/history', { roomId: 'fixture-room', membershipGeneration: 1 })).status).toBe(409);
    expect((await f.request('/history', { roomId: 'fixture-room', membershipGeneration: 3 })).status).toBe(400);
    await f.rooms.syncRoom({ ...metadata('fixture-room-two'), archived: true });
    expect((await f.request('/history', { roomId: 'fixture-room-two', membershipGeneration: 1 })).status).toBe(400);
  });

  it('preserves the actual mixed-speaker round order and includes an external reply in the next native input', async () => {
    const f = await fixture(), catalog = new StudioRuntimeCatalog();
    catalog.sync({ displayName: '合成用户', introduction: '', updatedAt: new Date(0).toISOString() }, ['fixture-remote', 'fixture-local'].map((partnerId): PartnerProfileSeed => ({
      partnerId, sourceMode: partnerId === 'fixture-remote' ? 'existing_thread' as const : 'local_cli' as const,
      publicIdentity: { displayName: partnerId, introduction: '', expertise: '', mentionName: partnerId }, management: { userProfile: false, personality: false, memoryMode: 'self_managed' },
      connectionSettings: partnerId === 'fixture-remote' ? {} : { __studioRuntime: { available: true, runtime: { kind: 'local', adapterType: 'codex_cli', workspaceGrantIds: [] } } },
    })));
    const nativeStart = vi.fn(async () => ({ runId: 'fixture-native-run', sessionId: 'fixture-native-session' }));
    const runtime = { prepareStudioTurn: async (_partner: unknown, roomId: string, roundId: string) => f.rooms.prepareTurn(roomId, roundId, 'fixture-local', 7, 'fixture-local-conversation'), startStudioTurn: nativeStart, cancelRun: vi.fn() };
    const orchestrator = new StudioOrchestrator(f.rooms, catalog, runtime, f.projects, undefined, undefined, f.service);
    const unsubscribe = f.rooms.subscribe(snapshot => orchestrator.handleSnapshot(snapshot));
    try {
      await f.rooms.setSettings('fixture-room', { speakingMode: 'round_robin', selectedPartnerIds: [], discussionProtectionEnabled: true });
      await orchestrator.startRound({ room: metadata(), messageId: 'fixture-mixed-message', content: '合成逐一回应', authorId: 'fixture-user', speakerQueue: [] });
      await vi.waitFor(async () => expect((await f.request('/jobs?waitMs=0')).body.job).toBeTruthy());
      expect(nativeStart).not.toHaveBeenCalled();
      const job = await f.accept((await f.request('/jobs?waitMs=0')).body.job);
      await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: { outcome: 'reply', text: '外部先回复' } });
      await vi.waitFor(() => expect(nativeStart).toHaveBeenCalledOnce());
      const call = nativeStart.mock.calls[0] as unknown as [{ prepared: { messages: Array<{ content: string }> } }];
      expect(call[0].prepared.messages.some(message => message.content === '外部先回复')).toBe(true);
    } finally { unsubscribe(); }
  });

  it('advances native invitations through the same queue and rejects invalid invitation results explicitly', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    expect((await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: { outcome: 'reply', text: '请下一位补充', mentionPartnerIds: ['fixture-local'] } })).body.state).toBe('completed');
    const round = (await f.rooms.getRoom(job.roomId))!.activeRound!;
    expect(round.members.at(-1)).toMatchObject({ partnerId: 'fixture-local', state: 'queued' });
    expect(round.participantIds).toContain('fixture-local');
    await f.rooms.cancelRound(job.roomId);
    const bad = await f.accept(await f.enqueue());
    expect((await f.request(`/jobs/${bad.jobId}/result`, { claimToken: bad.claimToken, result: { outcome: 'reply', text: '不应发布', mentionPartnerIds: ['not-a-member'] } })).body.state).toBe('failed');
    expect((await f.rooms.getRoom(job.roomId))!.messages.some(message => message.content === '不应发布')).toBe(false);
  });

  it('rejects an invitation to an external member with no connection for this room', async () => {
    const f = await fixture();
    const room = metadata();
    await f.rooms.syncRoom({ ...room, memberIds: [...room.memberIds, 'fixture-unconnected'] });
    const job = await f.accept(await f.enqueue());
    const reply = await f.request(`/jobs/${job.jobId}/result`, {
      claimToken: job.claimToken, result: { outcome: 'reply', text: 'unroutable', mentionPartnerIds: ['fixture-unconnected'] },
    });
    expect(reply.body.state).toBe('failed');
    expect((await f.rooms.getRoom(job.roomId))!.messages.some(message => message.content === 'unroutable')).toBe(false);
  });

  it('fails an unavailable bridge turn visibly rather than leaving a queued round stuck', async () => {
    const f = await fixture(), catalog = new StudioRuntimeCatalog();
    catalog.sync({ displayName: '合成用户', introduction: '', updatedAt: '' }, [{ partnerId: 'fixture-remote', sourceMode: 'existing_thread', publicIdentity: { displayName: '合成伙伴', introduction: '', expertise: '', mentionName: '合成伙伴' }, management: { userProfile: false, personality: false, memoryMode: 'self_managed' }, connectionSettings: {} }]);
    await f.host.configure({ ...(await f.service.configuration()), enabled: false });
    const orchestrator = new StudioOrchestrator(f.rooms, catalog, { prepareStudioTurn: vi.fn(), startStudioTurn: vi.fn(), cancelRun: vi.fn() }, f.projects, undefined, undefined, f.service);
    const unsubscribe = f.rooms.subscribe(snapshot => orchestrator.handleSnapshot(snapshot));
    try {
      await f.rooms.setSettings('fixture-room', { speakingMode: 'selected_partners', selectedPartnerIds: ['fixture-remote'], discussionProtectionEnabled: false });
      await orchestrator.startRound({ room: metadata(), messageId: 'fixture-offline', content: '离线合成任务', authorId: 'fixture-user', speakerQueue: [] });
      await vi.waitFor(async () => expect((await f.rooms.getRoom('fixture-room'))!.activeRound!.state).toBe('failed'));
      expect((await f.rooms.getRoom('fixture-room'))!.activeRound!.members[0].bridgeMessage).toContain('群聊连接不可用');
    } finally { unsubscribe(); }
  });

  it('reapplies a persisted result receipt without invoking a host or duplicating the message', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    const stored = await f.jobs.result(job.jobId, { outcome: 'reply', text: '持久结果恢复' });
    await f.rooms.completeBridgeTurn(stored, stored.result!, ['fixture-local']);
    expect((await f.request(`/jobs/${job.jobId}/result`, { claimToken: job.claimToken, result: stored.result })).status).toBe(200);
    expect((await f.rooms.getRoom(job.roomId))!.messages.filter(m => m.content === '持久结果恢复')).toHaveLength(1);
  });

  it.each([false, true])('reopens the SQLite worker and reconciles a received result without a native rerun (invalid invitation: %s)', async invalid => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    await f.jobs.result(job.jobId, { outcome: 'reply', text: '重启前已收到的结果', ...(invalid ? { mentionPartnerIds: ['not-a-member'] } : {}) });
    await f.host.dispose();
    const rooms = new StudioRoomStore(f.file), projects = new ProjectMutationCoordinator();
    const identity = (id: string) => ['fixture-remote', 'fixture-local', 'fixture-unconnected'].includes(id) ? { sourceMode: id === 'fixture-local' ? 'local_cli' : 'existing_thread', displayName: id } : undefined;
    const jobs = new GroupBridgeJobStore(path.join(f.directory, 'jobs.sqlite'));
    const service = new GroupBridgeService(new GroupBridgeAccessStore(path.join(f.directory, 'access.json'), 0, true), jobs, new GroupQueryService(rooms, projects, identity), rooms, projects, identity);
    cleanup.push(() => service.dispose());
    await service.ready;
    expect((await jobs.get(job.jobId))!.state).toBe(invalid ? 'failed' : 'completed');
    expect((await rooms.getRoom(job.roomId))!.messages.filter(message => message.content === '重启前已收到的结果')).toHaveLength(invalid ? 0 : 1);
  });

  it('reads bounded long history and chunks without writing receipts or advancing cursors', async () => {
    const f = await fixture();
    const raw = JSON.parse(await readFile(f.file, 'utf8'));
    const room = raw.rooms['fixture-room'];
    room.messages = Array.from({ length: 210 }, (_, i) => ({ roomId: 'fixture-room', messageId: `fixture-history-${i + 1}`, seq: i + 1, roundId: 'fixture-history', authorType: 'user', authorId: 'fixture-user', content: i === 209 ? '长'.repeat(90_000) : '合成历史', createdAt: new Date(0).toISOString(), status: 'completed' }));
    room.nextSeq = 211; await writeFile(f.file, JSON.stringify(raw));
    const before = await readFile(f.file, 'utf8');
    const page = await f.query.history('fixture-remote', { roomId: 'fixture-room', membershipGeneration: 1 });
    expect('messages' in page && page.messages?.at(-1)).toMatchObject({ contentRequiresChunks: true });
    const chunk = await f.query.history('fixture-remote', { roomId: 'fixture-room', membershipGeneration: 1, messageId: 'fixture-history-210', offset: 0, limit: 16_000 });
    expect('content' in chunk && chunk.content?.length).toBe(16_000);
    const older = await f.query.history('fixture-remote', { roomId: 'fixture-room', membershipGeneration: 1, beforeSeq: 210 });
    expect('messages' in older && older.messages?.length).toBe(160);
    expect(await readFile(f.file, 'utf8')).toBe(before);
  });

  it('coalesces repeated host states without rewriting or broadcasting the group ledger', async () => {
    const f = await fixture(), job = await f.accept(await f.enqueue());
    const connection = f.access.connection(f.issued.connectionId)!;
    await f.service.report(connection, job.jobId, job.claimToken!, 'running', 'fixture-native');
    const changes = vi.spyOn(f.jobs, 'change'), ledger = vi.spyOn(f.rooms, 'markBridgeTurn');
    const ledgerReads = vi.spyOn(f.rooms, 'getRoom');
    const before = await readFile(f.file, 'utf8');
    for (let i = 0; i < 250; i++) await f.service.report(connection, job.jobId, job.claimToken!, 'running', 'fixture-native');
    expect(changes).not.toHaveBeenCalled(); expect(ledger).not.toHaveBeenCalled(); expect(ledgerReads).not.toHaveBeenCalled();
    expect(await readFile(f.file, 'utf8')).toBe(before);
    await f.service.report(connection, job.jobId, job.claimToken!, 'waiting_host');
    expect(ledger).toHaveBeenCalledOnce();
  });

  it('runs the reference connector against the actual HTTP host with one native execution', async () => {
    const f = await fixture(true);
    const controller = new AbortController(); let calls = 0;
    const connector = new GroupBridgeConnector({ url: f.url, ...f.issued, stateFile: path.join(f.directory, 'connector.json') }, {
      async run(job, context) { calls++; await context.status('running', 'fixture-sdk-native'); expect((await context.listRooms()) as object).toHaveProperty('rooms'); return { outcome: 'reply', text: `SDK ${job.roomId}` }; },
    });
    const loop = connector.run(controller.signal);
    try {
      const snapshot = await f.rooms.startRound({ room: metadata(), messageId: 'fixture-sdk-input', content: '合成 SDK 任务', authorId: 'fixture-user', speakerQueue: ['fixture-remote'] });
      await f.service.start(snapshot);
      const deadline = Date.now() + 8000;
      while ((await f.rooms.getRoom('fixture-room'))!.activeRound!.state !== 'completed' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
      expect((await f.rooms.getRoom('fixture-room'))!.activeRound!.state).toBe('completed'); expect(calls).toBe(1);
    } finally { controller.abort(); await loop; }
  });
});
