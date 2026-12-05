import { createHash, randomUUID } from 'node:crypto';
import { TextDecoder } from 'node:util';
import type { PartnerProfileSeed } from '../../shared/contracts/profiles';
import type { MemoryRecord } from '../../shared/memoryArchive';
import type { MemoryBackupData } from '../../shared/memoryBackup';
import { partnerBundleManifestSchema, type PartnerBundleManifest } from '../../shared/partnerBundle';
import { decodeMemoryBackup, encodeMemoryBackup } from '../memory/MemoryBackupFile';

const manifestName = 'manifest.json';
const personaName = '人设.md';
const memoryName = '记忆.md';
const memoryBackupName = '星丛记忆.asterium-memory.gz';
const instructionsName = '使用说明.md';
const decodeUtf8 = new TextDecoder('utf-8', { fatal: true });
const maxAvatarBytes = 10 * 1024 * 1024;

const avatarTypes = {
  '头像.png': 'image/png',
  '头像.jpg': 'image/jpeg',
  '头像.webp': 'image/webp',
} as const;

const instructions = [
  '# 伙伴资料包',
  '',
  '换到其他工具时，可从「人设.md」开始建立新的角色，再按需加入「记忆.md」中的内容。当前记忆与归档记忆分开列出。',
  '',
  '如果目标工具支持 SKILL.md，按它的说明导入 skills/ 下的文件夹。运行前先检查技能说明和脚本，依赖、账号和执行许可由新环境提供。',
  '',
  '回到星丛时，在「设置 → 伙伴管理 → 导入资料包」选择原 ZIP，可预览后恢复伙伴。连接需要重新配置。',
  '',
].join('\n');

type Identity = PartnerProfileSeed['publicIdentity'];
export type BundleSkill = { name: string; enabled: boolean; files: Map<string, Buffer> };
export type BundleContent = {
  packageId: string;
  identity: Identity;
  personality: string;
  systemPrompt: string;
  memory?: MemoryBackupData;
  skills: BundleSkill[];
};

export async function buildPartnerBundleFiles(content: Omit<BundleContent, 'packageId'>) {
  const { avatarDataUrl, ...identity } = content.identity;
  const avatar = parseAvatar(avatarDataUrl);
  const files = new Map<string, Buffer>([
    [personaName, Buffer.from(formatPersona(content))],
    [instructionsName, Buffer.from(instructions)],
  ]);
  if (avatar) files.set(avatar.name, avatar.bytes);
  if (content.memory) {
    files.set(memoryName, Buffer.from(formatMemory(content.memory.records)));
    files.set(memoryBackupName, await encodeMemoryBackup(content.memory));
  }
  const skills = content.skills.map((skill, index) => {
    const folder = 'skill-' + (index + 1);
    for (const [filename, bytes] of skill.files) files.set('skills/' + folder + '/' + filename, bytes);
    return { folder, name: skill.name, enabled: skill.enabled };
  });
  const manifest: PartnerBundleManifest = partnerBundleManifestSchema.parse({
    format: 'asterium.partner-bundle',
    version: 1,
    packageId: randomUUID(),
    identity,
    personality: content.personality,
    systemPrompt: content.systemPrompt,
    avatar: avatar?.name,
    memory: Boolean(content.memory),
    skills,
    files: [...files].map(([name, bytes]) => ({ path: name, sha256: digest(bytes) })),
  });
  files.set(manifestName, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  return files;
}

export async function parsePartnerBundleFiles(files: Map<string, Buffer>): Promise<BundleContent> {
  let manifest: PartnerBundleManifest;
  try {
    const bytes = files.get(manifestName);
    if (!bytes || bytes.length > 1024 * 1024) throw new Error('PARTNER_BUNDLE_INVALID');
    const value: unknown = JSON.parse(decodeUtf8.decode(bytes));
    if (value && typeof value === 'object' && 'format' in value && value.format === 'asterium.partner-bundle' && 'version' in value && value.version !== 1) {
      throw new Error('PARTNER_BUNDLE_VERSION');
    }
    manifest = partnerBundleManifestSchema.parse(value);
  } catch (error) {
    if (error instanceof Error && error.message === 'PARTNER_BUNDLE_VERSION') throw error;
    throw new Error('PARTNER_BUNDLE_INVALID', { cause: error });
  }

  const contents = new Map(files);
  contents.delete(manifestName);
  if (contents.size !== manifest.files.length) throw new Error('PARTNER_BUNDLE_INVALID');
  const checked = new Set<string>();
  for (const item of manifest.files) {
    const file = contents.get(item.path);
    if (!file || checked.has(item.path) || digest(file) !== item.sha256) throw new Error('PARTNER_BUNDLE_INVALID');
    checked.add(item.path);
  }
  takeFile(contents, personaName);
  takeFile(contents, instructionsName);
  const identity: Identity = { ...manifest.identity };
  if (manifest.avatar) {
    const bytes = takeFile(contents, manifest.avatar);
    validateAvatar(manifest.avatar, bytes);
    identity.avatarDataUrl = 'data:' + avatarTypes[manifest.avatar] + ';base64,' + bytes.toString('base64');
  }
  let memory: MemoryBackupData | undefined;
  if (manifest.memory) {
    takeFile(contents, memoryName);
    memory = await decodeMemoryBackup(takeFile(contents, memoryBackupName));
  }

  const skills = readSkillEntries(manifest, contents);
  if (contents.size) throw new Error('PARTNER_BUNDLE_INVALID');
  return { packageId: manifest.packageId, identity, personality: manifest.personality, systemPrompt: manifest.systemPrompt, memory, skills };
}

function readSkillEntries(manifest: PartnerBundleManifest, contents: Map<string, Buffer>) {
  const skillsByFolder = new Map<string, BundleSkill>();
  for (const skill of manifest.skills) {
    if (skillsByFolder.has(skill.folder)) throw new Error('PARTNER_BUNDLE_INVALID');
    skillsByFolder.set(skill.folder, { name: skill.name, enabled: skill.enabled, files: new Map() });
  }
  for (const [name, bytes] of contents) {
    const match = /^skills\/([^/]+)\/(.+)$/.exec(name);
    if (!match) continue;
    const skill = skillsByFolder.get(match[1]);
    if (!skill) throw new Error('PARTNER_BUNDLE_INVALID');
    skill.files.set(match[2], bytes);
    contents.delete(name);
  }
  for (const skill of skillsByFolder.values()) {
    if (!skill.files.has('SKILL.md') || skill.files.size > 256) throw new Error('PARTNER_BUNDLE_INVALID');
    let size = 0;
    for (const [name, bytes] of skill.files) {
      size += bytes.length;
      if (bytes.length > 1024 * 1024 || size > 8 * 1024 * 1024 || name.split('/').length > 13) throw new Error('PARTNER_BUNDLE_LIMIT');
      for (let index = name.indexOf('/'); index !== -1; index = name.indexOf('/', index + 1)) {
        if (skill.files.has(name.slice(0, index))) throw new Error('PARTNER_BUNDLE_INVALID');
      }
    }
  }
  return [...skillsByFolder.values()];
}

function takeFile(files: Map<string, Buffer>, name: string) {
  const file = files.get(name);
  if (!file) throw new Error('PARTNER_BUNDLE_INVALID');
  files.delete(name);
  return file;
}

function digest(file: Buffer) {
  return createHash('sha256').update(file).digest('hex');
}

function parseAvatar(value?: string) {
  if (!value) return undefined;
  if (value.length > maxAvatarBytes * 1.4) throw new Error('PARTNER_BUNDLE_LIMIT');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new Error('PARTNER_BUNDLE_INVALID');
  const name = match[1] === 'png' ? '头像.png' : match[1] === 'jpeg' ? '头像.jpg' : '头像.webp';
  const bytes = Buffer.from(match[2], 'base64');
  validateAvatar(name, bytes);
  return { name, bytes };
}

function validateAvatar(name: keyof typeof avatarTypes, bytes: Buffer) {
  if (bytes.length > maxAvatarBytes) throw new Error('PARTNER_BUNDLE_LIMIT');
  const valid = name === '头像.png' ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    : name === '头像.jpg' ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) throw new Error('PARTNER_BUNDLE_INVALID');
}

function formatPersona({ identity, personality, systemPrompt }: Omit<BundleContent, 'packageId'>) {
  return [
    '# ' + identity.displayName, '',
    '## 名字与简介', '', identity.displayName, '', identity.introduction, '',
    '## 称呼与擅长', '', identity.mentionName, '', identity.expertise, '',
    '## 性格与相处方式', '', personality, '',
    '## 稳定指令', '', systemPrompt, '',
  ].join('\n');
}

function formatMemory(records: MemoryRecord[]) {
  const formatRecord = (record: MemoryRecord) => [
    '### ' + (record.occurredAt || record.createdAt), '',
    record.tags.length ? '标签：' + record.tags.join('、') : '', '',
    record.body, '',
    ...record.comments.map(comment => '补充（' + comment.createdAt + '）：' + comment.content + '\n'),
  ].join('\n');
  return [
    '# 记忆', '', '## 当前记忆', '',
    ...records.filter(record => !record.deletedAt).map(formatRecord),
    '## 归档记忆', '',
    ...records.filter(record => record.deletedAt).map(formatRecord),
  ].join('\n');
}
