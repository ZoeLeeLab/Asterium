import { randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { assertCanonicalPathOutsideProtectedRoots } from '../security/ProtectedPathPolicy';
import { normalizeReportedLocalPath } from '../security/localPath';
import { record } from './AntigravityAcpClient';
import type { AntigravityEventPayload } from './AntigravityNativeEvents';

type Claim = { path: string; toolCallId?: string; changeKind?: 'create' | 'modify' };
/** Public ACP output only. No filesystem watching, private DBs, or inferred tool authority. */
export class AntigravityFileResults {
  private readonly tools = new Map<string, { status?: string; claims: Claim[] }>();
  private readonly claims: Claim[] = [];
  private text = '';
  constructor(private readonly cwd: string, private readonly protectedRoots: readonly string[] = [], private readonly additionalDirectories: readonly string[] = []) {}

  update(update: Record<string, unknown>) {
    if (update.sessionUpdate === 'agent_message_chunk') {
      const content = record(update.content);
      if (content?.type === 'text' && typeof content.text === 'string') this.text = (this.text + content.text).slice(0, 1024 * 1024);
      else this.resource(content);
      return;
    }
    if (!['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate)) || typeof update.toolCallId !== 'string') return;
    const id = update.toolCallId;
    if (!this.tools.has(id) && this.tools.size >= 512) return;
    const previous = this.tools.get(id);
    if (previous?.status === 'completed' || previous?.status === 'failed') return;
    const current = { status: typeof update.status === 'string' ? update.status : previous?.status, claims: previous?.claims ?? [] };
    // content replaces the previous array; never infer changes from locations or rawInput.
    if (Array.isArray(update.content)) current.claims = update.content.slice(0, 16).flatMap(block => {
      const value = record(block);
      if (value?.type === 'diff' && typeof value.path === 'string' && typeof value.newText === 'string') return [{ path: value.path, toolCallId: id, changeKind: value.oldText === null ? 'create' as const : 'modify' as const }];
      const content = record(value?.content);
      if (value?.type === 'content' && content?.type === 'resource_link' && typeof content.uri === 'string') return [{ path: content.uri, toolCallId: id }];
      return [];
    }).filter(claim => claim.path.length <= 2048);
    this.tools.set(id, current);
    if (current.status === 'completed') for (const claim of current.claims) this.add(claim);
  }

  private resource(content: Record<string, unknown> | undefined) {
    if (content?.type === 'resource_link' && typeof content.uri === 'string') this.add({ path: content.uri });
  }
  private add(claim: Claim) { if (this.claims.length < 128 && claim.path.length <= 8192) this.claims.push(claim); }

  async *finish(): AsyncIterable<AntigravityEventPayload> {
    // Only explicit links in the assistant's answer, never arbitrary mentioned paths.
    for (const match of this.text.matchAll(/!?\[[^\]\n]{0,512}\]\((?:<([^>\n]+)>|([^\s)]+))\)/g)) this.add({ path: match[1] ?? match[2] });
    if (!this.claims.length) return;
    const root = await realpath(this.cwd);
    const available = await Promise.all(this.additionalDirectories.map(directory => realpath(directory).catch(() => undefined)));
    const roots = [root, ...available.filter((directory): directory is string => directory !== undefined)];
    const contains = (target: string) => roots.some(directory => { const relative = path.relative(directory, target); return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative); });
    const seen = new Set<string>();
    for (const claim of this.claims) {
      // Remote URLs and non-file schemes are not fetched or auto-opened.
      if (/^[a-z][a-z\d+.-]*:/i.test(claim.path) && !/^file:/i.test(claim.path) && !/^[a-z]:[\\/]/i.test(claim.path)) continue;
      const toolCallId = `antigravity-result-${randomUUID()}`;
      try {
        // Official Windows ACP diffs use /C:/... while resource links use file:///C:/....
        const source = process.platform === 'win32' && /^\/[a-z]:[\\/]/i.test(claim.path) ? claim.path.slice(1) : claim.path;
        const target = normalizeReportedLocalPath(source, root);
        // Reject unrelated volumes/UNC hosts before any filesystem lookup or network access.
        if (!contains(target)) throw new Error('OUTSIDE_WORKSPACE');
        const resolved = await realpath(target);
        if (!contains(resolved)) throw new Error('OUTSIDE_WORKSPACE');
        await assertCanonicalPathOutsideProtectedRoots(resolved, this.protectedRoots);
        const info = await stat(resolved);
        if (!info.isFile()) throw new Error('NOT_A_FILE');
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seen.has(key)) continue;
        seen.add(key);
        yield { type: 'file.produced', artifactId: toolCallId, toolCallId: claim.toolCallId,
          name: path.basename(resolved), artifactRef: resolved, source: { kind: 'local_path', path: resolved },
          sizeBytes: info.size, changeKind: claim.changeKind, registrationMethod: 'automatic' };
      } catch {
        yield { type: 'tool.started', toolCallId, toolName: 'receive_file', summary: '接收文件结果', mutatesExternalState: false };
        yield { type: 'tool.completed', toolCallId, outcome: 'failure', summary: '文件无法加入文件区', detail: '文件不存在、不是普通文件，或不在当前已授权的工作目录内。请让伙伴把结果保存到工作目录后重新提供文件链接。' };
      }
    }
  }
}
