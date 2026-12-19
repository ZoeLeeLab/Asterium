import { z } from 'zod';

export const PARTNER_TOOLS_PAIRING_PATH = '/api/asterium/partner-tools';
export const partnerToolsHostStatusSchema = z.object({
  version: z.literal(1), pairingSupported: z.literal(true), fileRootConfigured: z.boolean(),
  pairingId: z.string().uuid().optional(), requiresToolReload: z.boolean().optional(),
}).strict();
export type PartnerToolsHostStatus = z.infer<typeof partnerToolsHostStatusSchema>;
export const groupBridgeHostStateSchema = z.object({ version: z.literal(1), connectionId: z.string().uuid(), state: z.enum(['starting', 'connected', 'disconnected', 'unauthorized', 'unknown', 'stopped']) }).strict();
export type GroupBridgeHostState = z.infer<typeof groupBridgeHostStateSchema>;
export interface PartnerToolsStatus {
  state: 'unpaired' | 'paired' | 'pending' | 'revoked';
  credentialId?: string;
  requiresToolReload?: boolean;
}
export interface PartnerToolsApi {
  groupBridge(partnerId: string, connectionId: string, action?: 'reconnect'): Promise<GroupBridgeHostState>;
  status(partnerId: string): Promise<PartnerToolsStatus>;
  pair(partnerId: string): Promise<PartnerToolsStatus>;
  disconnect(partnerId: string): Promise<PartnerToolsStatus>;
}
