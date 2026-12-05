import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { NotificationCards } from './components/notifications/NotificationCards';
import { useNotificationAppearance } from './components/notifications/useNotificationAppearance';
import type { NotificationCardsSnapshot } from '../shared/notificationCards';
import './styles/tokens.css';
import './styles/themes.css';
import './styles/rainy-study.css';
import './styles/sea-letter.css';
import './styles/olympian-garden.css';
import './styles/alice-wonderland.css';
import './styles/notification-cards.css';

// eslint-disable-next-line react-refresh/only-export-components -- Dedicated reminder window entry.
function NotificationWindow() {
  const [state, setState] = useState<NotificationCardsSnapshot>({ items: [], hiddenCount: 0 });
  useNotificationAppearance();
  useEffect(() => {
    const api = window.asteriumNotificationCards;
    if (!api) return;
    let live = true;
    let received = false;
    const unsubscribe = api.onChanged(next => { received = true; if (live) setState(next); });
    void api.get().then(next => { if (live && !received) setState(next); }).catch(() => undefined);
    return () => { live = false; unsubscribe(); };
  }, []);
  return <NotificationCards snapshot={state}
    onOpen={id => { void window.asteriumNotificationCards?.open(id).catch(() => undefined); }}
    onDismiss={id => { void window.asteriumNotificationCards?.dismiss(id).catch(() => undefined); }}
    onHover={(id, paused) => { void window.asteriumNotificationCards?.hover(id, paused).catch(() => undefined); }} />;
}

createRoot(document.getElementById('root')!).render(<NotificationWindow />);
