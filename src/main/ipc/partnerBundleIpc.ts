import { randomUUID } from 'node:crypto';
import { app, dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { DESKTOP_IPC as AGENT_IPC } from '../../shared/desktopIpc';
import { extensionIdSchema } from '../../shared/apiExtensions';
import type { PartnerBundleImportPreview } from '../../shared/partnerBundle';
import type { BundleContent } from '../partner/PartnerBundleContent';
import type { PartnerBundleService } from '../partner/PartnerBundleService';
import { assertCanonicalPathOutsideProtectedRoots } from '../security/ProtectedPathPolicy';

const filters = [{ name: '伙伴资料包', extensions: ['zip'] }];

export function registerPartnerBundleIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: PartnerBundleService,
  protectedRoots: readonly string[],
  requireSender: (event: IpcMainInvokeEvent) => BrowserWindow,
) {
  let draft: { id: string; senderId: number; bundle: BundleContent } | undefined;
  let busy = false;

  ipcMain.handle(AGENT_IPC.partnerBundlePrepareExport, (event, value: unknown) => {
    requireSender(event);
    return service.prepareExport(bundlePartnerId(value));
  });

  ipcMain.handle(AGENT_IPC.partnerBundleExport, async (event, value: unknown, selection: unknown) => {
    const window = requireSender(event);
    const partnerId = bundlePartnerId(value);
    if (!Array.isArray(selection) || selection.length > 256 || new Set(selection).size !== selection.length
      || !selection.every(item => extensionIdSchema.safeParse(item).success)) throw new Error('PARTNER_BUNDLE_INVALID');
    if (busy) throw new Error('PARTNER_BUNDLE_BUSY');
    busy = true;
    try {
      const displayName = await service.exportName(partnerId);
      const name = [...displayName.replace(/[<>:"/\\|?*]/g, '_')]
        .map(character => character.charCodeAt(0) < 32 ? '_' : character).join('').slice(0, 80);
      const result = await dialog.showSaveDialog(window, { title: '导出伙伴资料包', defaultPath: '星丛伙伴-' + name + '.zip', filters });
      if (result.canceled || !result.filePath) return false;
      await assertCanonicalPathOutsideProtectedRoots(result.filePath, [...protectedRoots, app.getPath('userData')]);
      await service.export(partnerId, selection, result.filePath);
      return true;
    } finally {
      busy = false;
    }
  });

  ipcMain.handle(AGENT_IPC.partnerBundleChooseImport, async (event): Promise<PartnerBundleImportPreview | null> => {
    const window = requireSender(event);
    if (busy) throw new Error('PARTNER_BUNDLE_BUSY');
    busy = true;
    draft = undefined;
    try {
      const result = await dialog.showOpenDialog(window, { title: '选择伙伴资料包', filters, properties: ['openFile'] });
      if (result.canceled || !result.filePaths[0]) return null;
      const bundle = await service.readImport(result.filePaths[0]);
      const id = randomUUID();
      const existingPartnerId = await service.alreadyRestored(bundle);
      draft = { id, senderId: event.sender.id, bundle };
      return {
        id,
        identity: bundle.identity,
        memoryCount: bundle.memory?.records.length ?? 0,
        skills: bundle.skills.map(({ name, enabled }) => ({ name, enabled })),
        existingPartnerId,
      };
    } finally {
      busy = false;
    }
  });

  ipcMain.handle(AGENT_IPC.partnerBundleConfirmImport, async (event, id: unknown) => {
    requireSender(event);
    if (busy) throw new Error('PARTNER_BUNDLE_BUSY');
    const current = draft;
    if (!current || current.senderId !== event.sender.id || current.id !== id) throw new Error('PARTNER_BUNDLE_PREVIEW_EXPIRED');
    busy = true;
    try {
      const restored = await service.restore(current.bundle);
      draft = undefined;
      return restored;
    } finally {
      busy = false;
    }
  });

  ipcMain.handle(AGENT_IPC.partnerBundleCancelImport, (event, id: unknown) => {
    requireSender(event);
    if (!busy && draft && draft.id === id && draft.senderId === event.sender.id) draft = undefined;
  });

  return () => { draft = undefined; };
}

function bundlePartnerId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(value)) throw new Error('PARTNER_BUNDLE_INVALID');
  return value;
}
