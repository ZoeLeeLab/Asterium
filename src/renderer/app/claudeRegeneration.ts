import type { AsteriumAgentsApi } from '../../shared/desktopBridge';
import { AGENT_PROTOCOL_VERSION, type AsteriumRuntimeContextInput, type SendMessageCommand } from '../../shared/agentProtocol';
import { ASTERIUM_USER_ID, isAsteriumUser } from '../../shared/identity';
import type { Conversation, LocalCliPartner, Message, PrototypeAction } from '../types/domain';

export function regenerateClaude({ conversation, partner, editedContent, dispatch, agents, runtimeContext }: {
  conversation: Conversation; partner: LocalCliPartner; editedContent?: string;
  dispatch(action: PrototypeAction): void; agents: Pick<AsteriumAgentsApi, 'sendLocalCliMessage' | 'sendClaudeMessage'> | undefined; runtimeContext: AsteriumRuntimeContextInput;
}) {
  if (!conversation.sessionId || conversation.awaitingFirstResponse || !agents) return;
  const user = [...conversation.messages].reverse().find(message => isAsteriumUser(message.authorId));
  const assistant = [...conversation.messages].reverse().find(message => !isAsteriumUser(message.authorId));
  if (!user || user.isGuidance || !assistant?.runId) return;
  const content = editedContent?.trim() ?? user.content, clientMessageId = 'client-message-' + crypto.randomUUID();
  const message: Message = { ...user, content, clientMessageId, status: 'sending', error: undefined };
  dispatch({ type: 'replaceLastTurn', conversationId: conversation.id, messages: conversation.messages.slice(0, conversation.messages.indexOf(user)),
    sessionId: conversation.sessionId, restoreOnFailure: true });
  dispatch({ type: 'sendChatMessage', conversationId: conversation.id, message });
  const command: SendMessageCommand = { protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', replyFormat: 'asterium', commandId: 'command-' + crypto.randomUUID(),
    partnerId: partner.id, conversationId: conversation.id, connectionSource: 'local_cli', clientMessageId, sessionId: conversation.sessionId,
    messageId: message.id, sourceMessage: { messageId: message.id, authorType: 'user', authorId: ASTERIUM_USER_ID, content,
      createdAt: message.createdAt, occurredAt: message.occurredAt },
    claudeRegenerate: { runId: assistant.runId, ...(editedContent !== undefined ? { replacementText: content } : {}) },
    content: { type: 'text', text: content || '重新生成上一轮回复' }, ...(user.attachments?.length ? { attachments: user.attachments } : {}),
    execution: { permissionMode: conversation.permissionMode ?? partner.defaultPermissionMode ?? 'manual', planMode: conversation.planMode ?? 'default' }, runtimeContext };
  const grant = conversation.workspaceBinding?.cwdGrantId ?? conversation.partnerRootGrantId ?? partner.partnerRootGrantId;
  const operation = agents.sendLocalCliMessage ? agents.sendLocalCliMessage('claude_code', partner.id, grant, partner.workspaceGrantIds ?? [], command)
    : agents.sendClaudeMessage(partner.id, grant, partner.workspaceGrantIds ?? [], command);
  void operation
    .then(receipt => dispatch({ type: 'bindRunReceipt', conversationId: conversation.id, clientMessageId, ...receipt }))
    .catch(error => {
      const first = String(error).includes('CLAUDE_REGENERATION_FIRST_TURN_UNSUPPORTED');
      dispatch({ type: 'messageSendFailed', conversationId: conversation.id, clientMessageId,
        error: { code: first ? 'CLAUDE_REGENERATION_FIRST_TURN_UNSUPPORTED' : 'CLAUDE_REGENERATION_FAILED',
          message: first ? 'CC 首轮暂不支持原生重答，已保留原回复。' : '未能确认原生重答位置，已保留原对话。请确认原会话未变化后再试。', stage: 'adapter', retryable: !first } });
    });
}
