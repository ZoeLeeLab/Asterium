/** Main-owned selection. Paths are display data; execution always resolves the grant. */
export interface ConversationWorkspaceBinding {
  version: number;
  cwdGrantId?: string;
  directory?: string;
}

export interface ConversationWorkspaceRequest {
  partnerId: string;
  conversationId: string;
  cwdGrantId: string;
  expectedVersion: number;
}

export function conversationWorkspaceFailure(cause: unknown): import('./agentProtocol').ProtocolError | undefined {
  const detail = cause instanceof Error ? cause.message : String(cause);
  if (!detail.includes('CONVERSATION_WORKSPACE_')) return undefined;
  return { code: 'CONVERSATION_WORKSPACE_CHANGED', stage: 'authorization', retryable: true,
    message: detail.includes('BUSY') ? '当前对话仍有任务在运行，请稍后重试。' : detail.includes('CHANGED')
      ? '这条任务的目录设置已变化，尚未执行。请确认目录后重试。' : '这条对话的目录暂不可用，请重新选择后重试。' };
}
