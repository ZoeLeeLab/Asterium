import { z } from 'zod';

export const WINDOWS_SCREENSHOT_SHORTCUT = 'Ctrl+Shift+A';

// Preserve the saved preference so older builds can still read it after a downgrade.
const legacyScreenshotShortcuts = Array.from('ABDEFGHKLMNOPQRSTUWXY0123456789', key => `Ctrl+Shift+${key}` as const);
const legacyScreenshotShortcut = z.enum(['system', ...legacyScreenshotShortcuts] as const);

const notifications = z.object({ completed: z.boolean(), approval: z.boolean(), automationFailed: z.boolean() }).strict();
const notificationPresentation = z.enum(['card', 'system']);
export const generalSettingsSchema = z.object({
  launchAtLogin: z.boolean(), closeAction: z.enum(['tray', 'quit']), sendShortcut: z.enum(['enter', 'ctrl_enter']),
  screenshotShortcut: legacyScreenshotShortcut.default('system'),
  notifications, language: z.literal('zh-CN'),
  notificationPresentation: notificationPresentation.default('card'),
  sandboxEnabled: z.boolean().default(false), sandboxAllowNetwork: z.boolean().default(false),
  checkUpdatesAtStartup: z.boolean().default(true), includePrereleaseUpdates: z.boolean().default(true),
  defaultProjectRoot: z.string().min(1).optional(),
}).strict();
// Defaults migrate stored files. Partial edits must only contain explicitly changed values.
export const generalSettingsUpdateSchema = generalSettingsSchema.omit({ notifications: true, screenshotShortcut: true }).partial().extend({ notifications: notifications.partial().optional(), notificationPresentation: notificationPresentation.optional(), checkUpdatesAtStartup: z.boolean().optional(), includePrereleaseUpdates: z.boolean().optional(), sandboxEnabled: z.boolean().optional(), sandboxAllowNetwork: z.boolean().optional(), defaultProjectRoot: z.string().min(1).nullable().optional() }).strict();
export type GeneralSettings = z.infer<typeof generalSettingsSchema>;
export type GeneralSettingsUpdate = z.infer<typeof generalSettingsUpdateSchema>;
export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  launchAtLogin: false, closeAction: 'tray', sendShortcut: 'enter', screenshotShortcut: 'system',
  notifications: { completed: true, approval: true, automationFailed: true }, language: 'zh-CN',
  notificationPresentation: 'card',
  sandboxEnabled: false, sandboxAllowNetwork: false,
  checkUpdatesAtStartup: true, includePrereleaseUpdates: true,
};
export interface GeneralSettingsSnapshot {
  revision: number;
  settings: GeneralSettings;
  startupSupported: boolean;
}
export interface AsteriumGeneralSettingsApi {
  get: () => Promise<GeneralSettingsSnapshot>;
  update: (patch: GeneralSettingsUpdate) => Promise<GeneralSettingsSnapshot>;
  onChanged: (listener: (snapshot: GeneralSettingsSnapshot) => void) => () => void;
  previewNotification?: () => Promise<void>;
}

export interface StorageLocations {
  userDataDirectory: string;
  canChooseUserDataDirectory?: boolean;
  defaultProjectRoot: string;
  customized: boolean;
}
export interface AsteriumStorageApi {
  get(): Promise<StorageLocations>;
  chooseUserDataDirectory(): Promise<string | null>;
  chooseProjectRoot(): Promise<StorageLocations | null>;
  resetProjectRoot(): Promise<StorageLocations>;
  openProjectRoot(): Promise<void>;
}
