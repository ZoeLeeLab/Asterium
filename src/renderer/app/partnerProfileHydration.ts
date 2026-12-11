import type { PartnerProfilesSyncResult } from '../../shared/agentProtocol';
import type { Partner, PrototypeState } from '../types/domain';

// Compare fields directly: serializing a profile would copy its large avatar strings.
function sameFields<T extends object>(left: T | undefined, right: T | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .every(key => left[key as keyof T] === right[key as keyof T]);
}

function retainEqual<T extends object>(previous: T | undefined, incoming: T | undefined) {
  return sameFields(previous, incoming) ? previous : incoming;
}

export function hydratePartnerProfiles(state: PrototypeState, profiles: PartnerProfilesSyncResult): PrototypeState {
  const snapshots = new Map(profiles.partners.map(profile => [profile.partnerId, profile]));
  const userProfile = { ...state.userProfile, ...profiles.user, audience: 'all' as const };
  let partnersChanged = false;
  const partners = state.partners.map(partner => {
    const profile = snapshots.get(partner.id);
    if (!profile) return partner;
    const next = {
      ...partner,
      publicIdentity: retainEqual(partner.publicIdentity, profile.publicIdentity),
      profileManagement: retainEqual(partner.profileManagement, profile.management),
      profileRevision: profile.revision,
      recentModel: retainEqual(partner.recentModel, profile.recentModel),
      ...(profile.management.personality
        ? partner.sourceMode === 'api_partner'
          ? { personality: profile.personality ?? '', systemPrompt: profile.systemPrompt || undefined }
          : { managedPersonality: profile.personality ?? '', managedSystemPrompt: profile.systemPrompt || undefined }
        : {}),
    } as Partner;
    if (sameFields(partner, next)) return partner;
    partnersChanged = true;
    return next;
  });
  let conversationsChanged = false;
  const conversations = state.conversations.map(conversation => {
    const model = snapshots.get(conversation.partnerId)?.conversationModels[conversation.id];
    if (!model || sameFields(conversation.runtimeModel, model)) return conversation;
    conversationsChanged = true;
    return { ...conversation, runtimeModel: model };
  });
  const userChanged = !sameFields(state.userProfile, userProfile);
  if (!userChanged && !partnersChanged && !conversationsChanged) return state;
  return {
    ...state,
    userProfile: userChanged ? userProfile : state.userProfile,
    partners: partnersChanged ? partners : state.partners,
    conversations: conversationsChanged ? conversations : state.conversations,
  };
}
