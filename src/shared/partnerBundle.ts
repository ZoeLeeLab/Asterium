import { z } from 'zod';
import type { PartnerProfileSnapshot } from './contracts/profiles';

const avatarName = z.enum(['头像.png', '头像.jpg', '头像.webp']);
const skillFolder = z.string().regex(/^skill-[1-9][0-9]{0,2}$/);

export const partnerBundleManifestSchema = z.object({
  format: z.literal('asterium.partner-bundle'),
  version: z.literal(1),
  packageId: z.uuid(),
  identity: z.object({
    displayName: z.string().trim().min(1).max(80),
    introduction: z.string().max(20_000),
    expertise: z.string().max(20_000),
    mentionName: z.string().max(80),
  }).strict(),
  personality: z.string().max(40_000),
  systemPrompt: z.string().max(80_000),
  avatar: avatarName.optional(),
  memory: z.boolean(),
  skills: z.array(z.object({
    folder: skillFolder,
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
  }).strict()).max(256),
  files: z.array(z.object({
    path: z.string().min(1).max(512),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }).strict()).max(4096),
}).strict();

export type PartnerBundleManifest = z.infer<typeof partnerBundleManifestSchema>;

export interface PartnerBundleExportPreview {
  name: string;
  hasAvatar: boolean;
  memoryCount: number;
  memoryManaged: boolean;
  skills: Array<{ id: string; name: string; enabled: boolean; available: boolean }>;
}

export interface PartnerBundleImportPreview {
  id: string;
  identity: PartnerProfileSnapshot['publicIdentity'];
  memoryCount: number;
  skills: Array<{ name: string; enabled: boolean }>;
  existingPartnerId?: string;
}

export interface PartnerBundleApi {
  prepareExport: (partnerId: string) => Promise<PartnerBundleExportPreview>;
  export: (partnerId: string, skillIds: string[]) => Promise<boolean>;
  chooseImport: () => Promise<PartnerBundleImportPreview | null>;
  confirmImport: (id: string) => Promise<PartnerProfileSnapshot>;
  cancelImport: (id: string) => Promise<void>;
}
