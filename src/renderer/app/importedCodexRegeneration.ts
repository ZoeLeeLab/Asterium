import type { AsteriumAgentsApi } from '../../shared/desktopBridge';
import { AGENT_PROTOCOL_VERSION, type AsteriumRuntimeContextInput, type SendMessageCommand } from '../../shared/agentProtocol';
import { ASTERIUM_USER_ID, isAsteriumUser } from '../../shared/identity';
import type { Conversation, LocalCliPartner, Message, PrototypeAction } from '../types/domain';

/** The normal chat controls submit intent; Main finds the native fork boundary. */
export function regenerateImportedCodex({ conversation, view, partner, editedContent, dispatch, agents, runtimeContext }: {
  conversation: Conversation; view: Conversation; partner: LocalCliPartner; editedContent?: string;
  dispatch(action: PrototypeAction): void; agents: Pick<AsteriumAgentsApi, 'sendLocalCliMessage'> | undefined; runtimeContext: AsteriumRuntimeContextInput;
}) {
  if (view.id !== conversation.id || view.sessionId !== conversation.sessionId || !conversation.sessionId || conversation.awaitingFirstResponse || !agents?.sendLocalCliMessage) return;
  const user = [...view.messages].reverse().find(message => isAsteriumUser(message.authorId));
  const assistant = [...view.messages].reverse().find(message => !isAsteriumUser(message.authorId) && message.runId);
  if (!user || user.isGuidance || !assistant?.runId) return;
  const clientMessageId = 'client-message-' + crypto.randomUUID(), now = new Date();
  const content = editedContent?.trim() ?? user.content;
  const message: Message = { ...user, authorId: ASTERIUM_USER_ID, content, clientMessageId, status: 'sending', error: undefined };
  const turnId = assistant.runId;
  dispatch({ type: 'replaceLastTurn', conversationId: conversation.id,
    messages: conversation.messages.filter(item => item.id !== user.id && item.runId !== turnId && item.id !== assistant.id), sessionId: conversation.sessionId, restoreOnFailure: true });
  dispatch({ type: 'sendChatMessage', conversationId: conversation.id, message });
  const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', replyFormat: 'asterium', commandId: 'command-' + crypto.randomUUID(),
    partnerId: partner.id, conversationId: conversation.id, connectionSource: 'local_cli', clientMessageId, messageId: message.id,
    sourceMessage: { messageId: message.id, authorType: 'user', authorId: ASTERIUM_USER_ID, content, createdAt: message.createdAt, occurredAt: message.occurredAt ?? now.toISOString() },
    sessionId: conversation.sessionId, codexRegenerate: { turnId, ...(editedContent !== undefined ? { replacementText: content } : {}) },
    content: { type: 'text', text: content || '重新生成上一轮回复' },
    execution: { permissionMode: conversation.permissionMode ?? partner.defaultPermissionMode ?? 'manual', planMode: conversation.planMode ?? 'default',
      ...(conversation.codexModel ? { codexModel: conversation.codexModel } : {}) }, runtimeContext,
  };
  void agents.sendLocalCliMessage('codex_cli', partner.id, conversation.workspaceBinding?.cwdGrantId ?? conversation.partnerRootGrantId ?? partner.partnerRootGrantId,
    partner.workspaceGrantIds ?? [], command, partner.codexRuntimeId, partner.codexRuntime?.environment)
    .then(receipt => dispatch({ type: 'bindRunReceipt', conversationId: conversation.id, clientMessageId, ...receipt }))
    .catch(error => dispatch({ type: 'messageSendFailed', conversationId: conversation.id, clientMessageId, error: {
      code: 'CODEX_REGENERATION_FAILED', stage: 'adapter', retryable: true,
      message: error instanceof Error && /TURN_CHANGED/.test(error.message) ? '原生对话已更新，请刷新后再重答。' : '重答未完成，已保留原对话。',
    } }));
}
