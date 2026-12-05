export type ExternalThreadProvider = 'rikkahub' | 'operit';

export function isExternalThreadProvider(value: unknown): value is ExternalThreadProvider {
  return value === 'rikkahub' || value === 'operit';
}

export const externalThreadNames: Readonly<Record<ExternalThreadProvider, string>> = {
  rikkahub: 'RikkaHub',
  operit: 'Operit',
};

export interface ExternalThreadSite {
  provider: ExternalThreadProvider;
  serviceUrl: string;
  credentialRef: string;
}

export interface ExternalThreadConnection extends ExternalThreadSite {
  threadId: string;
}

export interface ExternalThreadSummary {
  id: string;
  title: string;
}

export interface ExternalThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  occurredAt: string;
}

export interface ExternalThreadSnapshot {
  threadId: string;
  messages: ExternalThreadMessage[];
  generating: boolean;
}
