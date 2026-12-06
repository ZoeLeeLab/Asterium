import type { ApiService } from './apiConnections';

export const CHATGPT_OAUTH_PREFIX = 'chatgpt-oauth-';
export const CHATGPT_API_ENDPOINT = 'https://api.openai.com/v1';
export function isChatGptOAuthReference(ref: string) { return ref.startsWith(CHATGPT_OAUTH_PREFIX); }
export interface ChatGptOAuthAccount { id: string; label: string; connected: boolean }
export interface ChatGptOAuthSnapshot {
  accounts: ChatGptOAuthAccount[];
  phase: 'idle' | 'waiting' | 'exchanging' | 'complete' | 'cancelled' | 'failed';
  message?: string;
}
export interface ChatGptOAuthBridge {
  status(): Promise<ChatGptOAuthSnapshot>;
  begin(accountId?: string): Promise<ChatGptOAuthSnapshot>;
  cancel(): Promise<ChatGptOAuthSnapshot>;
  signOut(accountId: string): Promise<ChatGptOAuthSnapshot>;
  manageUsage(): Promise<ChatGptOAuthSnapshot>;
}
export function chatGptOAuthService(account: ChatGptOAuthAccount): ApiService {
  return { id: account.id, name: account.label, protocol: 'responses', endpoint: CHATGPT_API_ENDPOINT, credentialRef: account.id };
}
