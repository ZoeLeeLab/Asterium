// @vitest-environment node
import { mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testRm } from '../helpers/autoTest.mjs';
import { ApiExtensionStore } from '../../src/main/api/ApiExtensionStore';
import { SkillPackageLoader } from '../../src/main/api/extensions/SkillPackageLoader';
import { PartnerMemoryService } from '../../src/main/memory/PartnerMemoryService';
import { PartnerBundleService } from '../../src/main/partner/PartnerBundleService';
import { readPartnerBundleZip, writePartnerBundleZip } from '../../src/main/partner/PartnerBundleZip';
import { PartnerProfileStore } from '../../src/main/partner/PartnerProfileStore';
import type { MemoryRecord } from '../../src/shared/memoryArchive';

const roots: string[] = [];
const at = '2026-06-15T12:00:00.000Z';
const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+edC8AAAAASUVORK5CYII=';
const partnerId = 'partner-bundle-fixture';

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => testRm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-bundle-test-'));
  roots.push(root);
  function environment(name: string) {
    const home = path.join(root, name);
    const data = path.join(home, 'AsteriumData');
    const profiles = new PartnerProfileStore(data);
    const memories = new PartnerMemoryService(profiles);
    const extensions = new ApiExtensionStore(path.join(home, 'extensions.json'), { save: vi.fn(), get: vi.fn(), delete: vi.fn() }, () => true);
    const skills = new SkillPackageLoader(extensions, [data]);
    const service = new PartnerBundleService({ profiles, memories, extensions, skills, skillRoot: () => path.join(home, 'bundle-skills'), protectedRoots: [data] });
    return { home, profiles, memories, extensions, skills, service };
  }
  const source = environment('source');
  await source.profiles.savePartner({
    partnerId,
    sourceMode: 'api_partner',
    publicIdentity: { displayName: '合成读者', mentionName: '读者', introduction: '合成简介', expertise: '整理资料', avatarDataUrl: avatar },
    management: { userProfile: true, personality: true, memoryMode: 'asterium' },
    personality: '耐心阅读',
    systemPrompt: '引用合成资料时标记出处',
    connectionSettings: { provider: 'custom', credentialRef: 'synthetic-private-binding', endpoint: 'https://fixture.invalid' },
  });
  const record: MemoryRecord = {
    schemaVersion: 1, memoryId: 'fixture-active', partnerId,
    type: 'relationship_with_user', body: '这是一条合成记忆', weight: 4, status: 'active',
    tags: ['合成'], createdAt: at, updatedAt: at, sources: [],
    comments: [{ commentId: 'fixture-comment', content: '额外说明', createdAt: at }],
  };
  await source.memories.create(partnerId, record);
  await source.memories.create(partnerId, { ...record, memoryId: 'fixture-archived', body: '这是一条合成归档记忆', comments: [] });
  await source.memories.softDelete(partnerId, 'fixture-archived');
  const skill = path.join(source.home, 'original-skill');
  await mkdir(path.join(skill, 'references'), { recursive: true });
  await writeFile(path.join(skill, 'SKILL.md'), '---\nname: synthetic-reader\ndescription: Read synthetic data\n---\nRead references/example.md.\n');
  await writeFile(path.join(skill, 'references', 'example.md'), 'Synthetic skill resource.');
  await writeFile(path.join(skill, '.env'), 'SYNTHETIC_IGNORED_SETTING=fixture');
  let config = await source.extensions.upsert({
    expectedVersion: 0, name: '合成技能', enabled: false, configuration: { type: 'skill', directory: skill },
  });
  const selected = config.extensions[0].id;
  config = await source.extensions.upsert({
    expectedVersion: config.version, name: '缺失技能', enabled: true, configuration: { type: 'skill', directory: path.join(source.home, 'missing-skill') },
  });
  const missing = config.extensions.find(item => item.name === '缺失技能')!.id;
  await source.extensions.setBinding({ expectedVersion: config.version, partnerId, extensionIds: [selected, missing] });
  return { root, source, environment, selected, missing, record };
}

describe('partner data bundle', () => {
  it('exports readable files and restores the same content and selected skill into clean storage', async () => {
    const { root, source, environment, selected, missing, record } = await setup();
    const preview = await source.service.prepareExport(partnerId);
    expect(preview).toMatchObject({ name: '合成读者', hasAvatar: true, memoryManaged: true, memoryCount: 2 });
    expect(preview.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: selected, enabled: false, available: true }),
      expect.objectContaining({ id: missing, available: false }),
    ]));
    const archive = path.join(root, 'partner.zip');
    await source.service.export(partnerId, [selected], archive);
    const files = await readPartnerBundleZip(archive);
    expect(files.get('人设.md')?.toString()).toContain('引用合成资料时标记出处');
    expect(files.get('记忆.md')?.toString()).toMatch(/## 当前记忆[\s\S]*这是一条合成记忆[\s\S]*## 归档记忆[\s\S]*这是一条合成归档记忆/);
    expect(files.get('manifest.json')?.toString()).not.toContain('synthetic-private-binding');
    expect(files.get('manifest.json')?.toString()).not.toContain('original-skill');
    expect([...files.keys()]).not.toContain('skills/skill-1/.env');
    expect(files.get('skills/skill-1/references/example.md')?.toString()).toBe('Synthetic skill resource.');

    const target = environment('target');
    const bundle = await target.service.readImport(archive);
    expect(await target.service.alreadyRestored(bundle)).toBeUndefined();
    const imported = await target.service.restore(bundle);
    expect(imported).toMatchObject({ personality: '耐心阅读', systemPrompt: '引用合成资料时标记出处', publicIdentity: { avatarDataUrl: avatar } });
    expect(imported.partnerId).not.toBe(partnerId);
    const memory = await target.memories.exportBackup(imported.partnerId);
    expect(memory.records).toEqual(expect.arrayContaining([
      { ...record, partnerId: imported.partnerId },
      expect.objectContaining({ memoryId: 'fixture-archived', deletedAt: expect.any(String) }),
    ]));
    const config = await target.extensions.get();
    expect(config.extensions).toHaveLength(1);
    expect(config.extensions[0]).toMatchObject({ name: '合成技能', enabled: false, trust: 'untrusted', hasSecrets: false });
    expect(config.bindings).toEqual([{ partnerId: imported.partnerId, extensionIds: [config.extensions[0].id] }]);
    const installed = config.extensions[0].configuration;
    if (installed.type !== 'skill') throw new Error('Expected a restored skill');
    expect(await readFile(path.join(installed.directory, 'references', 'example.md'), 'utf8')).toBe('Synthetic skill resource.');
    expect(await target.service.alreadyRestored(bundle)).toBe(imported.partnerId);
    expect(await target.service.restore(bundle)).toEqual(imported);
    expect(await target.extensions.get()).toEqual(config);
  });

  it('rejects missing skill files, modified contents and unsafe archive paths', async () => {
    const { root, source, selected, missing } = await setup();
    const archive = path.join(root, 'partner.zip');
    await expect(source.service.export(partnerId, [missing], archive)).rejects.toThrow('PARTNER_BUNDLE_SKILL_UNAVAILABLE');
    await expect(readFile(archive)).rejects.toMatchObject({ code: 'ENOENT' });
    await source.service.export(partnerId, [selected], archive);
    const files = await readPartnerBundleZip(archive);
    files.set('人设.md', Buffer.from('Altered after export.'));
    const changed = path.join(root, 'changed.zip');
    await writePartnerBundleZip(changed, files);
    await expect(source.service.readImport(changed)).rejects.toThrow('PARTNER_BUNDLE_INVALID');
    const traversal = path.join(root, 'unsafe.zip');
    const zip = new JSZip();
    zip.file('../outside.txt', 'Synthetic invalid path', { createFolders: false });
    await writeFile(traversal, await zip.generateAsync({ type: 'nodebuffer' }));
    await expect(readPartnerBundleZip(traversal)).rejects.toThrow('PARTNER_BUNDLE_INVALID');
  });

  it('cleans up a failed skill registration and retries without a partial partner', async () => {
    const { root, source, environment, selected } = await setup();
    const archive = path.join(root, 'partner.zip');
    await source.service.export(partnerId, [selected], archive);
    const target = environment('target');
    const bundle = await target.service.readImport(archive);
    vi.spyOn(target.extensions, 'restoreBundleSkills').mockRejectedValueOnce(new Error('Synthetic storage failure'));
    await expect(target.service.restore(bundle)).rejects.toThrow('Synthetic storage failure');
    expect(await target.profiles.partnerIds()).toEqual([]);
    expect(await readdir(path.join(target.home, 'bundle-skills'))).toEqual([]);
    const restored = await target.service.restore(bundle);
    expect(await target.profiles.partnerIds()).toEqual([restored.partnerId]);
    expect((await target.extensions.get()).bindings).toHaveLength(1);
  });
});
