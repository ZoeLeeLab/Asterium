export const NOTIFICATION_CARD_IPC = {
  control: 'asterium:notification-card:control',
  changed: 'asterium:notification-card:changed',
} as const;

export type NotificationKind = 'completed' | 'approval' | 'automationFailed';
export interface DesktopNotificationMessage {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
}
export interface NotificationCardItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
}
export interface NotificationCardsSnapshot {
  items: NotificationCardItem[];
  hiddenCount: number;
}
export type NotificationCardAction =
  | { type: 'get' }
  | { type: 'open' | 'dismiss'; id: string }
  | { type: 'hover'; id: string; paused: boolean };

export interface AsteriumNotificationCardsApi {
  get(): Promise<NotificationCardsSnapshot>;
  open(id: string): Promise<void>;
  dismiss(id: string): Promise<void>;
  hover(id: string, paused: boolean): Promise<void>;
  onChanged(listener: (snapshot: NotificationCardsSnapshot) => void): () => void;
}
