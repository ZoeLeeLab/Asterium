import { useRef, useState } from 'react';
import type { WorkspaceGrant } from '../../../shared/agentProtocol';
import type { Conversation, Partner } from '../../types/domain';

export function ConversationWorkspacePicker({ partner, conversation, onChange }: {
  partner: Partner; conversation: Conversation; onChange: (grant: WorkspaceGrant) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const unavailable = conversation.activeRun || conversation.awaitingFirstResponse || conversation.pendingAuthorization || conversation.pendingUserInput || conversation.isArchived || conversation.isDisabled;
  const unsupported = partner.sourceMode === 'existing_thread' || partner.isPrototype || (partner.sourceMode === 'local_cli' && partner.adapterType === 'antigravity_acp');
  const grants = partner.sourceMode === 'existing_thread' ? [] : (partner.workspaceGrantIds ?? []).flatMap((grantId, i) => partner.workingDirectories?.[i] ? [{ grantId, displayPath: partner.workingDirectories[i] }] : []);
  if (partner.sourceMode === 'local_cli' && partner.partnerRootGrantId && partner.partnerRoot) grants.unshift({ grantId: partner.partnerRootGrantId, displayPath: partner.partnerRoot });
  const choices = grants.filter((g, i) => grants.findIndex(other => other.grantId === g.grantId) === i);
  const change = async (grant?: WorkspaceGrant) => {
    if (pending.current || unavailable || unsupported) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const selected = grant ?? await window.asteriumAgents?.selectWorkspace('workspace');
      if (selected) { await onChange(selected); setOpen(false); }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message.includes('BUSY') ? '请等待当前任务结束后再更换。' : message.includes('CHANGED') ? '目录设置已变化，请重新打开对话后再试。' : '目录未更换，请检查目录是否可用后重试。');
    } finally { pending.current = false; setBusy(false); }
  };
  if (unsupported || !window.asteriumAgents?.changeConversationWorkspace) return null;
  return <div className="conversation-workspace-picker">
    <button className="text-button" type="button" disabled={Boolean(unavailable) || busy} aria-expanded={open} onClick={() => { setOpen(!open); setError(''); }}>更换</button>
    {open && <div className="conversation-workspace-choices">
      {choices.map(grant => <button className="text-button" type="button" key={grant.grantId} disabled={busy} title={grant.displayPath} onClick={() => void change(grant)}>{grant.displayPath}</button>)}
      <button className="secondary-button" type="button" disabled={busy} onClick={() => void change()}>{busy ? '正在更换…' : '选择其他文件夹…'}</button>
    </div>}
    {error && <small role="alert" className="form-error">{error}</small>}
  </div>;
}
