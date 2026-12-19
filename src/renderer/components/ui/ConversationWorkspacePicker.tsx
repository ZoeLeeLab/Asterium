import { useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { WorkspaceGrant } from '../../../shared/agentProtocol';
import type { Conversation, Partner } from '../../types/domain';

export function ConversationWorkspacePicker({ partner, conversation, onChange }: {
  partner: Partner; conversation: Conversation; onChange: (grant: WorkspaceGrant) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const unavailable = conversation.activeRun || conversation.awaitingFirstResponse || conversation.pendingAuthorization || conversation.pendingUserInput || conversation.isArchived || conversation.isDisabled;
  const unsupported = partner.sourceMode === 'existing_thread' || partner.isPrototype || (partner.sourceMode === 'local_cli' && partner.adapterType === 'antigravity_acp');
  const change = async () => {
    if (pending.current || unavailable || unsupported) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const selected = await window.asteriumAgents?.selectWorkspace('workspace');
      if (selected) await onChange(selected);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message.includes('BUSY') ? '请等待当前任务结束后再更换。' : message.includes('CHANGED') ? '目录设置已变化，请重新打开对话后再试。' : '目录未更换，请检查目录是否可用后重试。');
    } finally { pending.current = false; setBusy(false); }
  };
  if (unsupported || !window.asteriumAgents?.changeConversationWorkspace) return null;
  return <>
    <button className="conversation-workspace-change" type="button" title={busy ? '正在更换目录…' : '更换目录'} aria-label="更换目录" aria-busy={busy} disabled={Boolean(unavailable) || busy} onClick={() => void change()}><ArrowLeftRight size={14} aria-hidden="true" /></button>
    {error && <small data-feedback="error" role="alert" className="form-error conversation-workspace-error">{error}</small>}
  </>;
}
