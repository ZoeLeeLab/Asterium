import { useEffect } from 'react';
import { ASTERIUM_USER_ID } from '../../shared/identity';
import { isExternalThreadProvider, type ExternalThreadConnection } from '../../shared/externalThreads';
import type { Message, PrototypeAction, PrototypeState } from '../types/domain';

export function useExternalThreadHistory(state: PrototypeState, dispatch: (action: PrototypeAction) => void, enabled: boolean) {
  const chat = enabled ? state.conversations.find(item => item.id === state.activeConversationId) : undefined;
  const partner = state.partners.find(item => item.id === chat?.partnerId);
  const external = partner?.sourceMode === 'existing_thread' && isExternalThreadProvider(partner.serviceType) && partner.configured && !partner.isRemoved ? partner : undefined;
  const provider = isExternalThreadProvider(external?.serviceType) ? external.serviceType : undefined;
  const conversationId = chat && !chat.activeRun && !chat.awaitingFirstResponse && !chat.isDisabled && !chat.isArchived
    && external?.threadId === chat.sessionId ? chat.id : undefined;
  const partnerId = external?.id;
  const serviceUrl = external?.serviceUrl;
  const threadId = external?.threadId;
  const credentialRef = external?.credentialRef;

  useEffect(() => {
    const read = window.asteriumAgents?.externalThreadRead;
    if (!read || !provider || !partnerId || !conversationId || !threadId || !serviceUrl || !credentialRef) return;
    const connection: ExternalThreadConnection = { provider, serviceUrl, threadId, credentialRef };
    let subscribed = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const snapshot = await read(connection);
        if (subscribed) dispatch({ type: 'externalThreadSnapshot', partnerId, conversationId, provider, snapshot });
      } catch {
        // Keep the local history when the phone is asleep or the connection is unavailable.
      } finally { pending = false; }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { subscribed = false; window.removeEventListener('focus', refresh); };
  }, [conversationId, credentialRef, dispatch, partnerId, provider, serviceUrl, threadId]);
}

export function syncExternalThreadMessages(state: PrototypeState, { partnerId, conversationId, provider, snapshot }: Extract<PrototypeAction, { type: 'externalThreadSnapshot' }>): PrototypeState {
  const chat = state.conversations.find(item => item.id === conversationId);
  const partner = state.partners.find(item => item.id === partnerId);
  if (snapshot.generating || !chat || chat.partnerId !== partnerId || chat.sessionId !== snapshot.threadId
    || chat.activeRun || chat.awaitingFirstResponse || chat.isDisabled || chat.isArchived
    || partner?.sourceMode !== 'existing_thread' || partner.serviceType !== provider || partner.threadId !== snapshot.threadId) return state;

  const previouslyLoaded = new Map(chat.messages.map(message => [message.id, message]));
  const ids = new Set<string>();
  const messages: Message[] = [];
  for (const item of snapshot.messages) {
    const id = provider + ':' + snapshot.threadId + ':' + item.id;
    if (ids.has(id)) continue;
    ids.add(id);
    const former = previouslyLoaded.get(id);
    const authorId = item.role === 'user' ? ASTERIUM_USER_ID : partnerId;
    messages.push(former?.content === item.text && former.occurredAt === item.occurredAt && former.authorId === authorId ? former : {
      id, authorId, content: item.text, occurredAt: item.occurredAt,
      createdAt: new Date(item.occurredAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    });
  }
  for (const message of chat.messages) {
    if (!message.error || ids.has(message.id)) continue;
    const synced = messages.some(item => item.authorId === ASTERIUM_USER_ID && item.content === message.content
      && item.occurredAt && message.occurredAt && Date.parse(item.occurredAt) >= Date.parse(message.occurredAt) - 2_000);
    if (!synced) messages.push(message);
  }
  if (messages.length === chat.messages.length && messages.every((item, index) => item === chat.messages[index])) return state;
  return { ...state, conversations: state.conversations.map(item => item !== chat ? item : {
    ...chat, messages, updatedAt: messages.at(-1)?.occurredAt ?? chat.updatedAt,
  }) };
}
