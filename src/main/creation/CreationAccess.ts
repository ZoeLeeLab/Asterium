import { open, opendir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { CreationContext, CreationRequest } from '../../shared/creationWeb';
import type { PermissionMode, PlanMode } from '../../shared/agentProtocol';
import { executionPermissions, type WorkspaceAccessScope } from '../execution/ExecutionPermissions';
import { validatePublicHttpsUrl } from '../security/PublicHttps';
import { readPublicText } from './readPublicText';

const id = z.string().min(1).max(512);
const ownerSchema = z.object({ conversationId: id, partnerId: id }).strict();
const target = z.string().min(1).max(2048).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const inputSchema = z.union([
  z.object({ action: z.enum(['get','list','readText','readImage']), target }).strict(),
  z.object({ action: z.literal('writeText'), target, content: z.string().max(128 * 1024) }).strict(),
]);
export interface AccessScope extends WorkspaceAccessScope {
  permissionMode: PermissionMode;
  planMode: PlanMode;
  binding: string;
}
type ResolveScope = (owner: CreationContext) => Promise<AccessScope>;
type Confirm = (action: CreationRequest['action'], destination: string) => Promise<boolean>;
const images = new Map([['.png','png'],['.jpg','jpeg'],['.jpeg','jpeg'],['.webp','webp'],['.gif','gif']]);
const writable = new Set(['.txt','.csv','.md','.json']);

function validatePath(value: string, scope: AccessScope) {
  // Check the lexical roots before realpath so even a rejected path cannot trigger a network share lookup.
  if (!scope.primaryDirectory || /^[/\\]{2}/.test(value) || value.replace(/^[a-z]:[/\\]/i, '').includes(':')) throw Error();
  const resolved = path.resolve(scope.primaryDirectory, value);
  if (/^[/\\]{2}/.test(resolved) || !scope.roots.some(root => {
    const relative = path.relative(root, resolved);
    return !path.isAbsolute(relative) && !/^\.\.(?:[/\\]|$)/.test(relative);
  })) throw Error();
  if (resolved.split(/[/\\]/).some(part => part.startsWith('.') || /[. ]$|^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(part))) throw Error();
  return resolved;
}

async function fileTarget(scope: AccessScope, input: CreationRequest) {
  const candidate = validatePath(input.target, scope);
  const resolved = await executionPermissions.resolveWorkspacePath(scope, candidate, input.action !== 'writeText');
  validatePath(resolved, scope);
  if (input.action === 'list') return resolved;
  const ext = path.extname(resolved).toLowerCase();
  if (input.action === 'writeText' && !writable.has(ext)) throw Error();
  if (input.action === 'readImage' && !images.has(ext)) throw Error();
  if (input.action === 'readText' && !writable.has(ext) && !['.log','.tsv','.xml','.yaml','.yml'].includes(ext)) throw Error();
  return resolved;
}

async function readLocal(file: string, image: boolean) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    const limit = image ? 3 * 1024 * 1024 : 256 * 1024;
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw Error();
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw Error();
      offset += bytesRead;
    }
    return image ? 'data:image/' + images.get(path.extname(file).toLowerCase()) + ';base64,' + bytes.toString('base64')
      : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally { await handle.close(); }
}

export class CreationAccess {
  private busy = false;
  constructor(private readonly scope: ResolveScope, private readonly web = readPublicText) {}

  async request(context: unknown, data: unknown, confirm: Confirm): Promise<string> {
    if (this.busy) throw Error();
    const owner = ownerSchema.parse(context);
    const input = inputSchema.parse(data);
    this.busy = true;
    try {
      const scope = await this.scope(owner);
      const recheck = async () => {
        if (JSON.stringify(await this.scope(owner)) !== JSON.stringify(scope)) throw Error();
      };
      if (input.action === 'get') {
        const url = validatePublicHttpsUrl(input.target);
        if (url.port || url.hash || url.href.length > 2048 || !await confirm('get', url.href)) throw Error();
        await recheck();
        const result = await this.web(url);
        await recheck();
        return result;
      }
      const write = input.action === 'writeText';
      if (write && !executionPermissions.extensionExecutionAllowed(scope)) throw Error();
      const file = await fileTarget(scope, input);
      // Interactive documents can outlive a model turn. Confirm the actual destination, never a label supplied by code.
      if (!await confirm(input.action, file)) throw Error();
      await recheck();
      if (await fileTarget(scope, input) !== file) throw Error();
      if (input.action === 'writeText') {
        const existing = await stat(file).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (existing && (!existing.isFile() || existing.nlink !== 1)) throw Error();
        const handle = await open(file, existing ? 'r+' : 'wx');
        try {
          const actual = await handle.stat();
          if (actual.nlink !== 1 || (existing && (actual.ino !== existing.ino || actual.dev !== existing.dev))
            || await realpath(file) !== file) throw Error();
          await handle.truncate(0);
          await handle.writeFile(input.content, 'utf8');
        } finally { await handle.close(); }
        return 'ok';
      }
      if (input.action === 'list') {
        const names: string[] = [];
        for await (const item of await opendir(file)) {
          if (!item.name.startsWith('.') && (item.isFile() || item.isDirectory())) names.push(item.name);
          if (names.length >= 256) break;
        }
        await recheck();
        return JSON.stringify(names);
      }
      const result = await readLocal(file, input.action === 'readImage');
      await recheck();
      return result;
    } finally { this.busy = false; }
  }
}
