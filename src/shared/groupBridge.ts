import { z } from 'zod';
import type { GroupHistoryQuery } from './groupQuery';

export const GROUP_BRIDGE_VERSION = 1;
export const groupBridgeConfigurationSchema = z.object({ enabled: z.boolean(), port: z.number().int().min(0).max(65535), publicOrigin: z.string().max(500) }).strict();
export type GroupBridgeConfiguration = z.infer<typeof groupBridgeConfigurationSchema>;
export const groupBridgeCapabilitiesSchema = z.object({ isolatedSessions: z.literal(true), cancellation: z.boolean().default(false), recovery: z.boolean().default(false) }).strict();
export type GroupBridgeCapabilities = z.infer<typeof groupBridgeCapabilitiesSchema>;
export const groupBridgeResultSchema = z.object({
  outcome: z.enum(['reply', 'pass', 'failed', 'cancelled']), text: z.string().max(80_000).optional(),
  mentionPartnerIds: z.array(z.string().min(1).max(200)).max(16).optional(),
}).strict().superRefine((value, context) => {
  if (value.outcome === 'reply' && !value.text?.trim()) context.addIssue({ code: 'custom', message: 'A visible reply is required' });
  if (value.outcome !== 'reply' && value.mentionPartnerIds?.length) context.addIssue({ code: 'custom', message: 'Only replies can invite members' });
});
export type GroupBridgeResult = z.infer<typeof groupBridgeResultSchema>;
export type GroupBridgeJobState = 'queued' | 'accepted' | 'running' | 'waiting_host' | 'unknown' | 'result_received' | 'completed' | 'failed' | 'cancelled';
export interface GroupBridgeScope { roomId: string; membershipGeneration: number; afterSeq: number }
export interface GroupBridgeConnection {
  connectionId: string; partnerId: string; revision: number; enabled: boolean; revoked: boolean; scopes: GroupBridgeScope[];
}
export interface GroupBridgePublicJob {
  jobId: string; connectionId: string; partnerId: string; roomId: string; roundId: string; turnId: string;
  membershipGeneration: number; bindingGeneration: number; sessionKey: string; conversationId: string;
  inputThroughSeq: number; input: string; state: GroupBridgeJobState; createdAt: string;
  claimToken?: string; nativeThreadId?: string;
}
export interface GroupBridgeStatus {
  configuration: GroupBridgeConfiguration; running: boolean; error?: string;
  connections: Array<GroupBridgeConnection & { connected: boolean; lastSeenAt?: string; capabilities?: GroupBridgeCapabilities; recentJobs: Array<Pick<GroupBridgePublicJob, 'jobId' | 'roomId' | 'state' | 'createdAt'>> }>;
  rooms: Array<{ roomId: string; name: string; memberIds: string[]; archived: boolean }>;
}
export interface GroupBridgeApi {
  connectionState?(roomId: string, partnerId: string): Promise<{ connected: boolean; enabled: boolean }>;
  status(): Promise<GroupBridgeStatus>;
  configure(value: GroupBridgeConfiguration): Promise<GroupBridgeStatus>;
  create(partnerId: string, roomIds: string[]): Promise<{ connectionId: string; key: string }>;
  update(connectionId: string, roomIds: string[], enabled: boolean): Promise<GroupBridgeStatus>;
  resetKey(connectionId: string): Promise<{ connectionId: string; key: string }>;
  revoke(connectionId: string): Promise<GroupBridgeStatus>;
  copy(value: string): Promise<void>;
}
export interface GroupBridgeHostPort {
  run(job: GroupBridgePublicJob, context: {
    signal: AbortSignal;
    status(state: 'running' | 'waiting_host', nativeThreadId?: string): Promise<void>;
    listRooms(): Promise<unknown>;
    readHistory(input: GroupHistoryQuery): Promise<unknown>;
  }): Promise<GroupBridgeResult>;
  /** Query an already submitted native run only. Never start/replay the model here. */
  recover?(job: GroupBridgePublicJob): Promise<GroupBridgeResult | undefined>;
}
