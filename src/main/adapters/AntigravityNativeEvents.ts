import type { AdapterEventBase, PartnerEvent } from '../../shared/agentProtocol';
import { record } from './AntigravityAcpClient';

type Payload<T> = T extends PartnerEvent ? Omit<T, keyof AdapterEventBase> : never;
export type AntigravityEventPayload = Payload<PartnerEvent>;

/** Protocol data is display-only. Never execute a command or infer approval here. */
export class AntigravityNativeEvents {
  private readonly tools = new Map<string, { title: string; kind: string; status: string; name: string; detail?: string }>();

  update(update: Record<string, unknown>): AntigravityEventPayload[] {
    if (update.sessionUpdate === 'plan' && Array.isArray(update.entries)) {
      const steps = update.entries.slice(0, 64).flatMap((value, index) => {
        const entry = record(value);
        if (typeof entry?.content !== 'string' || !['pending', 'in_progress', 'completed'].includes(String(entry.status))) return [];
        return [{ id: `antigravity-plan-${index}`, text: entry.content.slice(0, 2000), status: entry.status as 'pending' | 'in_progress' | 'completed' }];
      });
      return [{ type: 'plan.updated', steps, status: steps.length && steps.every(step => step.status === 'completed') ? 'completed'
        : steps.some(step => step.status === 'in_progress') ? 'executing' : 'planning' }];
    }
    if (!['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))) return [];
    const id = update.toolCallId;
    if (typeof id !== 'string' || !id || id.length > 512) return [];
    const previous = this.tools.get(id);
    if (!previous && this.tools.size >= 512) throw new Error('ANTIGRAVITY_ACP_INVALID');
    const title = typeof update.title === 'string' ? update.title.slice(0, 512) : previous?.title ?? 'Antigravity 工具';
    const kind = typeof update.kind === 'string' ? update.kind : previous?.kind ?? 'other';
    const name = typeof update.name === 'string' && update.name ? update.name.slice(0, 512) : previous?.name ?? title;
    const status = typeof update.status === 'string' ? update.status : previous?.status ?? 'pending';
    if (previous && ['completed', 'failed'].includes(previous.status)) return [];
    const detail = toolDetail(update) ?? previous?.detail;
    this.tools.set(id, { title, kind, status, name, detail });
    const events: AntigravityEventPayload[] = [];
    if (!previous) events.push({ type: 'tool.started', toolCallId: id, toolName: name,
      presentationName: ({ read: 'read_file', edit: 'write_file', delete: 'delete_file', execute: 'shell_command', search: 'search', fetch: 'web_fetch' } as Record<string, string>)[kind] ?? title,
      summary: title, mutatesExternalState: !['read', 'search', 'think'].includes(kind),
      detail,
    });
    if (['completed', 'failed'].includes(status)) events.push({ type: 'tool.completed', toolCallId: id,
      outcome: status === 'failed' ? 'failure' : 'success', summary: title, detail });
    else if (previous && (status !== previous.status || update.content !== undefined)) events.push({
      type: 'tool.progress', toolCallId: id, summary: title, detail,
    });
    return events;
  }
}

export function toolDetail(tool: Record<string, unknown>) {
  const lines: string[] = [];
  for (const location of Array.isArray(tool.locations) ? tool.locations.slice(0, 32) : []) {
    const path = record(location)?.path;
    if (typeof path === 'string') lines.push(path.slice(0, 2048));
  }
  // Only bounded public protocol content, never private native logs or reasoning files.
  for (const block of Array.isArray(tool.content) ? tool.content.slice(0, 16) : []) {
    const diff = record(block);
    if (diff?.type === 'diff' && typeof diff.path === 'string' && typeof diff.newText === 'string') {
      lines.push(`--- ${diff.path.slice(0, 2048)}\n+++ ${diff.path.slice(0, 2048)}\n${typeof diff.oldText === 'string' ? diff.oldText.slice(0, 4000).split('\n').map(line => '-' + line).join('\n') : ''}\n${diff.newText.slice(0, 4000).split('\n').map(line => '+' + line).join('\n')}`);
    }
    const content = record(record(block)?.content);
    if (content?.type === 'text' && typeof content.text === 'string') lines.push(content.text.slice(0, 8000));
  }
  if (tool.rawInput !== undefined) {
    try { lines.unshift(JSON.stringify(tool.rawInput).slice(0, 8000)); } catch { /* Ignore invalid display data. */ }
  }
  return lines.join('\n').slice(0, 16_000) || undefined;
}
