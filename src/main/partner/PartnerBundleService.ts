import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PartnerProfileSeed } from '../../shared/contracts/profiles';
import type { PartnerBundleExportPreview } from '../../shared/partnerBundle';
import type { ApiExtensionStore } from '../api/ApiExtensionStore';
import type { SkillPackageLoader } from '../api/extensions/SkillPackageLoader';
import type { PartnerMemoryService } from '../memory/PartnerMemoryService';
import { SqliteMemoryArchiveStore } from '../memory/SqliteMemoryArchiveStore';
import { assertCanonicalPathOutsideProtectedRoots } from '../security/ProtectedPathPolicy';
import { buildPartnerBundleFiles, parsePartnerBundleFiles, type BundleContent, type BundleSkill } from './PartnerBundleContent';
import { isPortableBundlePath, readPartnerBundleZip, writePartnerBundleZip } from './PartnerBundleZip';
import type { PartnerProfileStore } from './PartnerProfileStore';

type Options = {
  profiles: Pick<PartnerProfileStore, 'runtimeProfile' | 'importBundleProfile'>;
  memories: Pick<PartnerMemoryService, 'exportBackup'>;
  extensions: Pick<ApiExtensionStore, 'get' | 'restoreBundleSkills'>;
  skills: Pick<SkillPackageLoader, 'read'>;
  skillRoot: () => string;
  protectedRoots: readonly string[];
};

export class PartnerBundleService {
  constructor(private readonly options: Options) {}

  async exportName(partnerId: string) {
    return (await this.getProfile(partnerId)).publicIdentity.displayName;
  }

  async prepareExport(partnerId: string): Promise<PartnerBundleExportPreview> {
    const { profile, memory, skills } = await this.readExport(partnerId);
    return {
      name: profile.publicIdentity.displayName,
      hasAvatar: Boolean(profile.publicIdentity.avatarDataUrl),
      memoryCount: memory?.records.length ?? 0,
      memoryManaged: Boolean(memory),
      skills: await Promise.all(skills.map(async ({ id, name, enabled, configuration }) => ({
        id, name, enabled,
        available: configuration.type === 'skill' && await availableDirectory(configuration.directory),
      }))),
    };
  }

  async export(partnerId: string, selected: string[], target: string) {
    const { profile, memory, skills } = await this.readExport(partnerId);
    const bundled: BundleSkill[] = [];
    for (const id of selected) {
      const skill = skills.find(item => item.id === id);
      if (!skill || skill.configuration.type !== 'skill') throw new Error('PARTNER_BUNDLE_SKILLS_CHANGED');
      try {
        const pkg = await this.options.skills.read(skill.configuration.directory);
        bundled.push({ name: skill.name, enabled: skill.enabled, files: pkg.files });
      } catch {
        // The renderer only needs the display name, never the original directory.
        throw new Error('PARTNER_BUNDLE_SKILL_UNAVAILABLE: ' + skill.name);
      }
    }
    const files = await buildPartnerBundleFiles({
      identity: profile.publicIdentity,
      personality: profile.personality ?? '',
      systemPrompt: profile.systemPrompt ?? '',
      memory,
      skills: bundled,
    });
    await writePartnerBundleZip(target, files);
  }

  readImport(filePath: string) {
    return readPartnerBundleZip(filePath).then(parsePartnerBundleFiles);
  }

  async alreadyRestored(bundle: BundleContent) {
    const partnerId = bundlePartnerId(bundle);
    return await this.options.profiles.runtimeProfile(partnerId) ? partnerId : undefined;
  }

  async restore(bundle: BundleContent) {
    const partnerId = bundlePartnerId(bundle);
    const profile: PartnerProfileSeed = {
      partnerId,
      sourceMode: 'api_partner',
      publicIdentity: bundle.identity,
      management: { userProfile: true, personality: true, memoryMode: 'asterium' },
      personality: bundle.personality,
      systemPrompt: bundle.systemPrompt,
      connectionSettings: {},
    };
    return this.options.profiles.importBundleProfile(profile, async stagedProfile => {
      if (bundle.memory) {
        const archive = new SqliteMemoryArchiveStore(path.join(stagedProfile, 'private-memory', 'memory.sqlite'), partnerId);
        await archive.importBackup(bundle.memory);
      }
      if (bundle.skills.length) {
        const { registered, created } = await this.prepareImportedSkills(partnerId, bundle.skills);
        try {
          await this.options.extensions.restoreBundleSkills(partnerId, registered);
        } catch (error) {
          if (created) await rm(created, { recursive: true, force: true }).catch(() => undefined);
          throw error;
        }
      }
    });
  }

  private async readExport(partnerId: string) {
    const [profile, extensions] = await Promise.all([
      this.getProfile(partnerId),
      this.options.extensions.get(),
    ]);
    const bound = new Set(extensions.bindings.find(item => item.partnerId === partnerId)?.extensionIds);
    const skills = extensions.extensions.filter(item => item.configuration.type === 'skill' && bound.has(item.id));
    const memory = profile.management.memoryMode === 'asterium' ? await this.options.memories.exportBackup(partnerId) : undefined;
    return { profile, memory, skills };
  }

  private async getProfile(partnerId: string) {
    const profile = await this.options.profiles.runtimeProfile(partnerId);
    if (!profile) throw new Error('PARTNER_BUNDLE_PARTNER_MISSING');
    return profile;
  }

  private async prepareImportedSkills(partnerId: string, skills: BundleSkill[]) {
    const root = this.options.skillRoot();
    const destination = path.join(root, partnerId);
    await assertCanonicalPathOutsideProtectedRoots(destination, this.options.protectedRoots);
    await mkdir(root, { recursive: true });
    const rootInfo = await lstat(root);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('PARTNER_BUNDLE_IMPORT_CONFLICT');
    const registered = skills.map(({ name, enabled }, index) => ({
      name, enabled, directory: path.join(destination, 'skill-' + (index + 1)),
    }));
    const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (existing) {
      if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Error('PARTNER_BUNDLE_IMPORT_CONFLICT');
      for (const [index, skill] of skills.entries()) await this.verifySkillFiles(registered[index].directory, skill);
      return { registered, created: undefined };
    }

    const staged = await mkdtemp(path.join(root, '.partner-bundle-'));
    try {
      for (const [index, skill] of skills.entries()) {
        const directory = path.join(staged, 'skill-' + (index + 1));
        for (const [relative, bytes] of skill.files) {
          if (!isPortableBundlePath(relative)) throw new Error('PARTNER_BUNDLE_INVALID');
          const target = path.join(directory, relative);
          await mkdir(path.dirname(target), { recursive: true });
          await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
        }
        await this.verifySkillFiles(directory, skill);
      }
      await rename(staged, destination);
      return { registered, created: destination };
    } finally {
      await rm(staged, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async verifySkillFiles(directory: string, skill: BundleSkill) {
    const actual = await this.options.skills.read(directory);
    if (actual.files.size !== skill.files.size || [...skill.files].some(([name, bytes]) => !actual.files.get(name)?.equals(bytes))) {
      throw new Error('PARTNER_BUNDLE_IMPORT_CONFLICT');
    }
  }
}

function bundlePartnerId(bundle: BundleContent) {
  return 'partner-' + bundle.packageId.toLowerCase() + '-bundle';
}

async function availableDirectory(directory: string) {
  const info = await lstat(directory).catch(() => undefined);
  if (!info?.isDirectory() || info.isSymbolicLink()) return false;
  return (await lstat(path.join(directory, 'SKILL.md')).catch(() => undefined))?.isFile() ?? false;
}
