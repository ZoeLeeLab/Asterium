// @vitest-environment node
import { expect, it } from 'vitest';
import type { PartnerProfilesSyncResult } from '../../src/shared/agentProtocol';
import { hydratePartnerProfiles } from '../../src/renderer/app/partnerProfileHydration';
import { createTestState } from '../fixtures/applicationState';

function fixture() {
  const state = createTestState();
  state.partners[0].publicIdentity.avatarDataUrl = 'data:image/png;base64,' + 'A'.repeat(2 * 1024 * 1024);
  state.conversations = Array.from({ length: 21 }, (_, index) => ({
    id: 'fixture-profile-chat-' + index, partnerId: state.partners[0].id, title: 'Synthetic history',
    updatedAt: '2026-01-01T00:00:00.000Z', messages: [],
    runtimeModel: { model: 'fixture-model', observedAt: '2026-01-01T00:00:00.000Z', status: 'recent' as const, source: 'history' as const },
  }));
  const profiles: PartnerProfilesSyncResult = {
    user: state.userProfile,
    partners: state.partners.map(partner => ({
      partnerId: partner.id, directoryName: 'fixture', revision: 'fixture-revision',
      publicIdentity: partner.publicIdentity,
      management: partner.profileManagement ?? { personality: false, userProfile: false, memoryMode: 'none' },
      recentModel: partner.recentModel,
      conversationModels: Object.fromEntries(state.conversations.filter(c => c.partnerId === partner.id).map(c => [c.id, c.runtimeModel!])),
    })),
  };
  return { profiles, state: hydratePartnerProfiles(state, profiles) };
}

it('retains the entire state for separately delivered unchanged profiles with large avatars and 21 model bindings', () => {
  const { state, profiles } = fixture();
  for (let index = 0; index < 20; index++) {
    expect(hydratePartnerProfiles(state, structuredClone(profiles))).toBe(state);
  }
});

it('updates only the changed model binding and preserves messages, native permissions and an active run', () => {
  const { state, profiles } = fixture();
  const conversation = state.conversations[0];
  Object.assign(conversation, { permissionMode: 'full', activeRun: { runId: 'fixture-run', clientMessageId: 'fixture-client' } });
  const nextProfiles = structuredClone(profiles);
  nextProfiles.partners[0].conversationModels[conversation.id].observedAt = '2026-01-02T00:00:00.000Z';
  const next = hydratePartnerProfiles(state, nextProfiles);
  expect(next.partners).toBe(state.partners);
  expect(next.userProfile).toBe(state.userProfile);
  expect(next.conversations[0].runtimeModel?.observedAt).toBe('2026-01-02T00:00:00.000Z');
  expect(next.conversations[0].messages).toBe(conversation.messages);
  expect(next.conversations[0].activeRun).toBe(conversation.activeRun);
  expect(next.conversations[0].permissionMode).toBe('full');
  for (let index = 1; index < state.conversations.length; index++) expect(next.conversations[index]).toBe(state.conversations[index]);
  expect(hydratePartnerProfiles(next, structuredClone(nextProfiles))).toBe(next);
});

it('discovers external user, avatar-only and persona changes without relying on a profile revision alone', () => {
  const { state, profiles } = fixture();
  const incoming = structuredClone(profiles);
  incoming.user.introduction = 'Externally edited synthetic user';
  delete incoming.partners[0].publicIdentity.avatarDataUrl;
  incoming.partners[0].management.personality = true;
  incoming.partners[0].personality = 'Externally edited native persona';
  const apiIndex = state.partners.findIndex(p => p.sourceMode === 'api_partner');
  incoming.partners[apiIndex].management.personality = true;
  incoming.partners[apiIndex].personality = 'Externally edited API persona';
  const next = hydratePartnerProfiles(state, incoming);
  expect(next.userProfile.introduction).toBe(incoming.user.introduction);
  expect(next.partners[0].publicIdentity.avatarDataUrl).toBeUndefined();
  expect(next.partners[0].managedPersonality).toBe(incoming.partners[0].personality);
  expect(next.partners[apiIndex]).toMatchObject({ personality: incoming.partners[apiIndex].personality });
  expect(next.conversations).toBe(state.conversations);
  expect(next.partners[1]).toBe(state.partners[1]);
  expect(hydratePartnerProfiles(next, structuredClone(incoming))).toBe(next);
});
