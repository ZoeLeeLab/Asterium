import { Clock3, Package } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePrototype } from '../../app/PrototypeProvider';

export function WorkspaceShortcuts({ studio = false }: { studio?: boolean }) {
  const { state } = usePrototype(); const navigate = useNavigate(), location = useLocation();
  return <>
    <button type="button" onClick={() => navigate('/settings/partners?section=capabilities', { state: { from: location.pathname } })}><Package size={18} />伙伴能力中心</button>
    <button type="button" onClick={() => navigate(`/settings/partners?section=automations&${studio ? `room=${encodeURIComponent(state.activeGroupChatId)}` : `conversation=${encodeURIComponent(state.activeConversationId)}`}`, { state: { from: location.pathname } })}><Clock3 size={18} />自动化</button>
  </>;
}
