import type { PermissionMode } from '../../shared/agentProtocol';
import type { AntigravityAcpClient } from './AntigravityAcpClient';

const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** Only this native conversation process receives these session-local settings. */
export function antigravityPermissionProfile(mode: PermissionMode) {
  return mode === 'full' ? 'full' : mode === 'read_only' ? 'read_only' : 'review';
}

export const ANTIGRAVITY_READ_ONLY_DENY = [
  'write_file(*)', 'command(*)', 'unsandboxed(*)', 'mcp(*)', 'execute_url(*)', 'download_url(*)',
];

/** Use the actual session's choices and acknowledgement, never a guessed CLI mode. */
export class AntigravityPermissionPolicy {
  private configId?: string;
  private options: string[] = [];

  constructor(session: Record<string, unknown>) { this.observe(session); }

  available(): PermissionMode[] {
    return this.options.includes('default')
      ? ['read_only', 'manual', ...(this.options.includes('auto') ? ['automatic' as const] : []), 'full'] : [];
  }

  planAvailable() { return this.options.includes('plan'); }

  async apply(client: AntigravityAcpClient, sessionId: string, mode: PermissionMode, planMode: 'default' | 'plan' = 'default') {
    const value = planMode === 'plan' ? 'plan' : mode === 'automatic' ? 'auto' : 'default';
    if (!this.configId || !this.options.includes(value)) throw new Error('ANTIGRAVITY_PERMISSION_MODE_UNAVAILABLE');
    const result = await client.request('session/set_config_option', { sessionId, configId: this.configId, value });
    const current = this.observe(result);
    if (current !== value) throw new Error('ANTIGRAVITY_PERMISSION_MODE_UNCONFIRMED');
  }

  private observe(value: Record<string, unknown>) {
    const mode = (Array.isArray(value.configOptions) ? value.configOptions : []).map(record)
      .find(option => option?.category === 'mode' && option.type === 'select' && typeof option.id === 'string');
    if (!mode) return undefined;
    this.configId = String(mode.id);
    this.options = (Array.isArray(mode.options) ? mode.options : []).slice(0, 64).flatMap(item => {
      const option = record(item);
      return typeof option?.value === 'string' ? [option.value] : [];
    });
    return mode.currentValue;
  }
}
