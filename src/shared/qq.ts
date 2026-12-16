import { z } from 'zod';
import {
  automationTargetSchema,
  type AutomationTargetOption,
} from './automations';

const id = z.string().min(1).max(256);
export const qqInputSchema = z
  .object({
    id: id.optional(),
    revision: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(80),
    appId: z
      .string()
      .trim()
      .regex(/^\d{6,20}$/, '请填写机器人 AppID。'),
    secret: z.string().trim().min(1).max(256).optional(),
    enabled: z.boolean(),
    target: automationTargetSchema.refine(
      (v) => !v.roomId && v.sourceMode !== 'existing_thread',
      '请选择支持的已有单聊。',
    ),
  })
  .strict();
export type QQInput = z.infer<typeof qqInputSchema>;
export interface QQBotAccount extends Omit<
  QQInput,
  'secret' | 'id' | 'revision'
> {
  id: string;
  revision: number;
  configured: boolean;
  paired: boolean;
}
export type QQConnectionState =
  'paused' | 'disconnected' | 'connecting' | 'connected' | 'error';
export interface QQStatus {
  state: QQConnectionState;
  error?: string;
  receivedAt?: string;
  sentAt?: string;
}
export const QQ_JOB_STATES = [
  'queued',
  'starting',
  'running',
  'waiting_approval',
  'result_received',
  'result_saved',
  'sending',
  'delivered',
  'failed',
  'uncertain',
  'cancelled',
] as const;
export type QQJobState = (typeof QQ_JOB_STATES)[number];
export interface QQJobSummary {
  id: string;
  botId: string;
  state: QQJobState;
  createdAt: string;
  error?: string;
  canSend: boolean;
}
export interface QQView {
  accounts: QQBotAccount[];
  targets: AutomationTargetOption[];
  statuses: Record<string, QQStatus>;
  jobs: QQJobSummary[];
  backgroundEnabled: boolean;
}
export const qqAccountActionSchema = z
  .object({
    id,
    revision: z.number().int().positive(),
    action: z.enum(['enable', 'pause', 'reconnect', 'unpair', 'remove']),
  })
  .strict();
export type QQAccountAction = z.infer<typeof qqAccountActionSchema>;
export const qqJobActionSchema = z
  .object({ id, action: z.enum(['cancel', 'send_result', 'resolve']) })
  .strict();
export type QQJobAction = z.infer<typeof qqJobActionSchema>;
export interface AsteriumQQApi {
  get(): Promise<QQView>;
  save(input: QQInput): Promise<QQView>;
  accountAction(input: QQAccountAction): Promise<QQView>;
  pair(id: string): Promise<{ code: string; expiresAt: string }>;
  jobAction(input: QQJobAction): Promise<QQView>;
  onChanged(listener: () => void): () => void;
  onActivity(listener: (activity: QQActivity) => void): () => void;
}
export interface QQActivity {
  jobId: string;
  target: z.infer<typeof automationTargetSchema>;
  source: import('./singleChatMessages').SingleChatIndexedMessage;
  event: import('./agentProtocol').PartnerEvent;
}
