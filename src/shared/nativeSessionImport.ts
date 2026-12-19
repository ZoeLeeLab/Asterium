import type { WorkspaceGrant } from './agentProtocol';

export type NativeImportAdapter = 'claude_code' | 'antigravity_acp';

/** Immutable import provenance. The current conversation CWD is stored separately. */
export interface NativeSessionOrigin {
  adapterType: NativeImportAdapter;
  originalCwd: string;
  sessionFilePath?: string;
}

export interface NativeSessionImportPreview {
  selectionId: string;
  adapterType: NativeImportAdapter;
  sessionId: string;
  title: string;
  cwd: string;
  workspaceGrant: WorkspaceGrant;
}

export interface NativeSessionDiscovery {
  sessions: Array<{ selectionId: string; sessionId: string; title: string; cwd: string; updatedAt?: string; alreadyOpen?: boolean }>;
  nextCursor?: string;
}

export type NativeSessionImportResult =
  | { kind: 'conversation'; conversation: import('../renderer/types/domain').Conversation }
  | { kind: 'bound_elsewhere'; scope: import('./agentProtocol').NativeThreadScope };
