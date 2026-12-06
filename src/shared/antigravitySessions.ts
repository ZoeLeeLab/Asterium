export interface AntigravitySessionListRequest { workspaceGrantId: string; cursor?: string }
export interface AntigravitySessionList {
  sessions: Array<{ sessionId: string; title: string; updatedAt?: string; alreadyOpen?: boolean }>;
  nextCursor?: string;
}
