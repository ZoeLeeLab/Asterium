import { StrictMode, type ReactNode } from 'react';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { PartnerProfilesSyncResult } from '../../src/shared/agentProtocol';
import type { SingleChatHistoryWrite } from '../../src/shared/singleChatHistory';
import { PrototypeProvider, usePrototype } from '../../src/renderer/app/PrototypeProvider';
import { prepareSingleChatProfile } from '../../src/renderer/app/persistence';
import { usePartnerProfileRefresh } from '../../src/renderer/app/usePartnerProfileRefresh';
import { createTestState } from '../fixtures/applicationState';

afterEach(() => { window.asteriumAgents = undefined; window.asteriumConversations = undefined; });

function bridge(profiles: PartnerProfilesSyncResult, subscription = true) {
  const listeners = new Set<(profiles: PartnerProfilesSyncResult) => void>();
  const refresh = vi.fn(async () => {
    for (const listener of listeners) listener(structuredClone(profiles));
    return structuredClone(profiles);
  });
  window.asteriumAgents = {
    detectClaude: vi.fn(), selectWorkspace: vi.fn(), sendClaudeMessage: vi.fn(), cancelRun: vi.fn(), resumeSession: vi.fn(), onEvent: () => () => undefined,
    refreshPartnerProfiles: refresh,
    ...(subscription ? { onPartnerProfilesChanged: (listener: (profiles: PartnerProfilesSyncResult) => void) => {
      listeners.add(listener); return () => { listeners.delete(listener); };
    } } : {}),
  };
  return { refresh, listeners };
}

it('applies a desktop refresh once through its broadcast, keeps external events, and removes the subscription', async () => {
  const profiles: PartnerProfilesSyncResult = { user: { displayName: 'Synthetic', introduction: '', updatedAt: '' }, partners: [] };
  const { listeners, refresh } = bridge(profiles);
  const dispatch = vi.fn();
  const view = renderHook(() => usePartnerProfileRefresh(dispatch), {
    wrapper: ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>,
  });
  expect(listeners.size).toBe(1);
  await act(async () => { await expect(view.result.current()).resolves.toEqual(profiles); });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledTimes(1);
  act(() => { for (const listener of listeners) listener({ ...profiles, user: { ...profiles.user, introduction: 'External edit' } }); });
  expect(dispatch).toHaveBeenCalledTimes(2);
  view.unmount(); expect(listeners.size).toBe(0);
});

it('applies returned profiles when the bridge has no subscription and still permits retry after a failed refresh', async () => {
  const profiles: PartnerProfilesSyncResult = { user: { displayName: 'Synthetic', introduction: '', updatedAt: '' }, partners: [] };
  const { refresh } = bridge(profiles, false);
  const dispatch = vi.fn();
  const view = renderHook(() => usePartnerProfileRefresh(dispatch));
  refresh.mockRejectedValueOnce(new Error('Fixture temporary failure'));
  await act(async () => { await expect(view.result.current()).rejects.toThrow('Fixture temporary failure'); });
  expect(dispatch).not.toHaveBeenCalled();
  await act(async () => { await view.result.current(); });
  expect(dispatch).toHaveBeenCalledOnce();
});

it('keeps repeated real focus entry points write-free with 21 populated conversations, and persists one externally changed model', async () => {
  const state = createTestState();
  state.partners = [state.partners[0]];
  state.projects = []; state.groupChats = [];
  state.conversations = Array.from({ length: 21 }, (_, index) => ({
    id: 'fixture-focus-' + index, partnerId: state.partners[0].id, title: 'Synthetic long conversation', updatedAt: '2026-01-01T00:00:00.000Z',
    messages: Array.from({ length: 80 }, (_, turn) => ({ id: `fixture-${index}-${turn}`, authorId: state.partners[0].id, content: 'Synthetic history '.repeat(128), createdAt: '00:00' })),
    runtimeModel: { model: 'fixture-model', status: 'recent' as const, source: 'history' as const, observedAt: '2026-01-01T00:00:00.000Z' },
  }));
  state.activePartnerId = state.partners[0].id;
  state.activeConversationId = state.conversations[0].id;
  const profiles: PartnerProfilesSyncResult = {
    user: state.userProfile,
    partners: [{ partnerId: state.partners[0].id, directoryName: 'fixture', publicIdentity: state.partners[0].publicIdentity,
      management: state.partners[0].profileManagement!, conversationModels: Object.fromEntries(state.conversations.map(c => [c.id, c.runtimeModel!])) }],
  };
  const { refresh, listeners } = bridge(profiles);
  const write = vi.fn<(input: SingleChatHistoryWrite) => Promise<void>>(async () => undefined);
  window.asteriumConversations = { delete: vi.fn(), listDeleted: vi.fn(async () => []), migrateHistory: vi.fn(), writeHistory: write,
    openHistory: vi.fn(async () => ({ generation: 'fixture-generation', profile: prepareSingleChatProfile(state), conversations: state.conversations })),
  };
  let context!: ReturnType<typeof usePrototype>;
  function Probe() { context = usePrototype(); return null; }
  render(<MemoryRouter initialEntries={['/settings/partners']}><PrototypeProvider><Probe /></PrototypeProvider></MemoryRouter>);
  await waitFor(() => expect(context.state.conversations).toHaveLength(21));
  await act(async () => { fireEvent(window, new Event('focus')); });
  await waitFor(() => expect(context.state.partners[0].profileManagement).toEqual(profiles.partners[0].management));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const before = context.state;
  write.mockClear(); refresh.mockClear();
  for (let i = 0; i < 20; i++) await act(async () => { fireEvent(window, new Event('focus')); });
  expect(refresh).toHaveBeenCalledTimes(20);
  expect(context.state).toBe(before);
  expect(write).not.toHaveBeenCalled();
  const changed = structuredClone(profiles);
  changed.partners[0].conversationModels[state.conversations[0].id].model = 'fixture-new-model';
  act(() => { for (const listener of listeners) listener(changed); });
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  const changes = write.mock.calls[0][0].changes;
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ conversationId: state.conversations[0].id, upsert: [], remove: [], metadata: { runtimeModel: { model: 'fixture-new-model' } } });
  expect(context.state.conversations[0].messages).toBe(before.conversations[0].messages);
});
