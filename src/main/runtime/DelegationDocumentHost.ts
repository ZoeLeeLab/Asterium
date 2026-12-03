import { BrowserWindow } from 'electron';
import { z } from 'zod';
import type { ExtractDelegationDocument } from './DelegationDocuments';

const extractionReply = z.object({ text: z.string(), partial: z.boolean(), overflow: z.boolean() }).strict();

export function createDelegationDocumentHost(loadPage: (window: BrowserWindow) => Promise<void>): ExtractDelegationDocument {
  return async (format, bytes, budget, signal) => {
    signal.throwIfAborted();
    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        partition: 'asterium-delegation-documents', sandbox: true, contextIsolation: true,
        nodeIntegration: false, backgroundThrottling: false,
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    const destroy = () => { if (!window.isDestroyed()) window.destroy(); };
    const timeout = AbortSignal.timeout(20_000);
    const stop = AbortSignal.any([signal, timeout]);
    stop.addEventListener('abort', destroy, { once: true });
    try {
      await loadPage(window);
      stop.throwIfAborted();
      const input = [format, Buffer.from(bytes).toString('base64'), budget];
      const reply: unknown = await window.webContents.executeJavaScript(`globalThis.extractDelegationDocument(...${JSON.stringify(input)})`);
      stop.throwIfAborted();
      return extractionReply.parse(reply);
    } catch (error) {
      signal.throwIfAborted();
      if (timeout.aborted) throw new Error('DELEGATION_DOCUMENT_TIMEOUT', { cause: error });
      throw error;
    } finally {
      stop.removeEventListener('abort', destroy);
      destroy();
    }
  };
}
