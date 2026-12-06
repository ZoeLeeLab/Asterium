import { randomUUID } from 'node:crypto';
import type { ResolveAuthorizationCommand, SendMessageCommand, AuthorizationRequestedEvent } from '../../shared/agentProtocol';
import { record } from './AntigravityAcpClient';
import { toolDetail, type AntigravityEventPayload } from './AntigravityNativeEvents';

type Options = NonNullable<AuthorizationRequestedEvent['nativeOptions']>;
interface Pending {
  id: string; options: Options; tool: Record<string, unknown>;
  resolve(result: Record<string, unknown>): void;
}
const cancelled = () => ({ outcome: { outcome: 'cancelled' } });

/** Owns exactly one run on one live client. Serial display matches the shared approval card. */
export class AntigravityPermissions {
  private readonly queue: Pending[] = [];
  private closed = false;
  denied = false;
  get isPending() { return this.queue.length > 0; }
  constructor(private readonly command: SendMessageCommand, private readonly runId: string,
    private readonly sessionId: string, private readonly emit: (event: AntigravityEventPayload) => void) {}

  request(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed || params.sessionId !== this.sessionId) return Promise.resolve(cancelled());
    const tool = record(params.toolCall);
    if (typeof tool?.toolCallId !== 'string' || !tool.toolCallId || tool.toolCallId.length > 512) return Promise.resolve(cancelled());
    const options: Options = [];
    for (const value of Array.isArray(params.options) ? params.options : []) {
      const option = record(value);
      if (!option || typeof option.optionId !== 'string' || !option.optionId || option.optionId.length > 512
        || typeof option.name !== 'string' || !option.name || option.name.length > 512
        || !['allow_once', 'allow_always', 'reject_once', 'reject_always'].includes(String(option.kind))) return Promise.resolve(cancelled());
      options.push({ optionId: option.optionId, name: option.name, kind: option.kind as Options[number]['kind'] });
    }
    if (!options.length || options.length > 16 || new Set(options.map(option => option.optionId)).size !== options.length
      || this.queue.length >= 32) return Promise.resolve(cancelled());
    if (this.command.execution?.permissionMode === 'read_only' && !['read', 'search', 'think'].includes(String(record(params.toolCall)?.kind))) {
      this.denied = true;
      const reject = options.find(option => option.kind === 'reject_once');
      return Promise.resolve(reject ? { outcome: { outcome: 'selected', optionId: reject.optionId } } : cancelled());
    }
    if (this.command.execution?.permissionMode === 'full') {
      const allow = options.find(option => option.kind === 'allow_once');
      return Promise.resolve(allow ? { outcome: { outcome: 'selected', optionId: allow.optionId } } : cancelled());
    }
    return new Promise(resolve => {
      this.queue.push({ id: `antigravity-auth-${randomUUID()}`, options, tool: record(params.toolCall) ?? {}, resolve });
      if (this.queue.length === 1) this.show();
    });
  }

  resolve(command: ResolveAuthorizationCommand) {
    const pending = this.queue[0];
    if (this.closed || !pending || command.authorizationId !== pending.id || command.runId !== this.runId
      || command.sessionId !== this.sessionId || command.partnerId !== this.command.partnerId
      || command.conversationId !== this.command.conversationId || command.clientMessageId !== this.command.clientMessageId
      || command.connectionSource !== 'local_cli' || command.persistExtensionTrust) throw new Error('AUTHORIZATION_NOT_PENDING');
    const option = pending.options.find(option => command.nativeOptionId ? option.optionId === command.nativeOptionId
      : option.kind === (command.decision === 'deny' ? 'reject_once' : 'allow_once'));
    if (!option || option.kind.startsWith('allow') !== (command.decision === 'allow_once')) throw new Error('AUTHORIZATION_OPTION_INVALID');
    this.queue.shift();
    this.denied ||= command.decision === 'deny';
    this.emit({ type: 'authorization.resolved', authorizationId: pending.id, decision: command.decision });
    pending.resolve({ outcome: { outcome: 'selected', optionId: option.optionId } });
    this.show();
  }

  close() {
    this.closed = true;
    for (const pending of this.queue.splice(0)) {
      this.emit({ type: 'authorization.resolved', authorizationId: pending.id, decision: 'deny' });
      pending.resolve(cancelled());
    }
  }

  private show() {
    const pending = this.queue[0];
    if (!pending || this.closed) return;
    const kind = pending.tool.kind;
    this.emit({ type: 'authorization.requested', authorizationId: pending.id,
      ...(typeof pending.tool.toolCallId === 'string' ? { toolCallId: pending.tool.toolCallId } : {}),
      action: kind === 'read' ? 'read_file' : kind === 'edit' ? 'write_file' : kind === 'delete' ? 'delete_file' : kind === 'execute' ? 'run_command' : 'external_side_effect',
      risk: kind === 'read' ? 'low' : 'high', summary: typeof pending.tool.title === 'string' ? pending.tool.title.slice(0, 512) : 'Antigravity 请求操作权限',
      targets: toolDetail(pending.tool) ? [toolDetail(pending.tool)!] : [], nativeOptions: pending.options,
    });
  }
}
