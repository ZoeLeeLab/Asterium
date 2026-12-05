import { Bell, Check, ChevronRight, CircleAlert, X } from 'lucide-react';
import type { NotificationCardsSnapshot } from '../../../shared/notificationCards';

export function NotificationCards({ snapshot, onOpen, onDismiss, onHover }: {
  snapshot: NotificationCardsSnapshot;
  onOpen: (id: string) => void;
  onDismiss: (id: string) => void;
  onHover: (id: string, paused: boolean) => void;
}) {
  return <main className="notification-stack" aria-label="星丛桌面提醒">
    {snapshot.hiddenCount > 0 && <p className="notification-overflow" role="status">另有 {snapshot.hiddenCount} 条提醒</p>}
    {snapshot.items.map(item => {
      const Icon = item.kind === 'approval' ? Bell : item.kind === 'automationFailed' ? CircleAlert : Check;
      return <article className="notification-card" data-kind={item.kind} key={item.id}
        onMouseEnter={() => onHover(item.id, true)} onMouseLeave={() => onHover(item.id, false)}
        onFocus={() => onHover(item.id, true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onHover(item.id, false); }}>
        <span className="notification-symbol" aria-hidden="true"><Icon size={19} /></span>
        <button className="notification-open" type="button" onClick={() => onOpen(item.id)}>
          <strong>{item.title}</strong>
          <span>{item.body}</span>
          <small>{item.kind === 'approval' ? '打开并处理' : '打开查看'}<ChevronRight size={14} aria-hidden="true" /></small>
        </button>
        <button className="notification-dismiss" type="button" onClick={() => onDismiss(item.id)} aria-label={`关闭${item.title}提醒`}><X size={15} /></button>
      </article>;
    })}
  </main>;
}
