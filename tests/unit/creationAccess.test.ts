import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { CreationAccess, type AccessScope } from '../../src/main/creation/CreationAccess';
import { testRm } from '../helpers/autoTest.mjs';
import { readPublicText } from '../../src/main/creation/readPublicText';

const owner = { conversationId: 'fixture-chat', partnerId: 'fixture-partner' };
const allow = async () => true;
describe('isolated chat creation requests', () => {
  let scope: AccessScope, root: string, access: CreationAccess;
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'creation-test-')));
    scope = { primaryDirectory: root, roots: [root], protectedRoots: [], binding:'a', permissionMode:'manual', planMode:'default' };
    access = new CreationAccess(async () => ({ ...scope }));
    await writeFile(path.join(root,'a.txt'), '合成资料');
  });
  afterEach(async () => { await testRm(root, { recursive:true, force:true }); });

  it('allows a confirmed text read, image, directory and text write inside the selected root', async () => {
    const confirm = vi.fn(allow);
    expect(await access.request(owner, {action:'readText',target:'a.txt'}, confirm)).toBe('合成资料');
    expect(confirm).toHaveBeenCalledWith('readText',path.join(root,'a.txt'));
    await writeFile(path.join(root,'.hidden'), '');
    expect(await access.request(owner, {action:'list',target:'.'}, allow)).toBe('["a.txt"]');
    await writeFile(path.join(root,'b.png'), 'png');
    expect(await access.request(owner, {action:'readImage',target:'b.png'}, allow)).toBe('data:image/png;base64,cG5n');
    for (const target of ['new.md','a.txt']) {
      expect(await access.request(owner, {action:'writeText',target,content:'新'}, allow)).toBe('ok');
      expect(await readFile(path.join(root,target),'utf8')).toBe('新');
    }
  });

  it('fails closed for invalid requests, disallowed paths, protected profiles and large files', async () => {
    const confirm = vi.fn(allow);
    await mkdir(path.join(root,'profile'));
    scope.protectedRoots = [path.join(root,'profile')];
    const write = {action:'writeText',content:'合成资料'};
    for (const target of ['../outside.txt','//example.invalid/shared/a.txt','.config/file.txt','a.txt:other.txt','test.cmd','profile/private.txt']) {
      await expect(access.request(owner, {...write,target}, confirm)).rejects.toThrow();
    }
    for (const input of [{action:'run',target:'anything'}, {...write,target:'a.txt',partnerId:'other'},
      {action:'get',target:'http://example.org'}, {action:'get',target:'https://user:pass@example.org'}]) {
      await expect(access.request(owner, input, confirm)).rejects.toThrow();
    }
    expect(confirm).not.toHaveBeenCalled();
    await writeFile(path.join(root,'big.txt'), Buffer.alloc(262145));
    await expect(access.request(owner,{action:'readText',target:'big.txt'},allow)).rejects.toThrow();
  });

  it('checks permissions, user denial and binding changes before touching a file', async () => {
    const input = {action:'writeText',target:'a.txt',content:'替换'};
    const confirm = vi.fn(allow);
    scope.planMode = 'plan';
    await expect(access.request(owner,input,confirm)).rejects.toThrow();
    scope.planMode = 'default';
    scope.permissionMode = 'read_only';
    await expect(access.request(owner,input,confirm)).rejects.toThrow();
    expect(confirm).not.toHaveBeenCalled();
    scope.permissionMode = 'full';
    await expect(access.request(owner,input,async () => false)).rejects.toThrow();
    await expect(access.request(owner,input,async () => { scope.binding = 'b'; return true; })).rejects.toThrow();
    expect(await readFile(path.join(root,'a.txt'),'utf8')).toBe('合成资料');
  });

  it('checks HTTPS approval, refuses private addresses and drops late responses', async () => {
    const get = vi.fn(async () => '内容');
    const broker = new CreationAccess(async () => ({ ...scope }),get);
    const input = {action:'get',target:'https://example.org/a'};
    await expect(broker.request(owner,input,async () => false)).rejects.toThrow();
    expect(get).not.toHaveBeenCalled();
    expect(await broker.request(owner,input,allow)).toBe('内容');
    get.mockImplementationOnce(async () => { scope.binding = 'b'; return '迟到'; });
    await expect(broker.request(owner,input,allow)).rejects.toThrow();
    await expect(readPublicText(new URL('https://127.0.0.1'))).rejects.toThrow();
  });
});
