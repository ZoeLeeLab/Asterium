import { parentPort } from 'node:worker_threads';
import PostalMime from 'postal-mime';
import { convert } from 'html-to-text';

export async function parseMail(bytes: Uint8Array) {
  if (bytes.byteLength > 2 * 1024 * 1024) throw Error('MAIL_TOO_LARGE');
  const mail = await PostalMime.parse(bytes);
  const text =
    mail.text ||
    (mail.html
      ? convert(mail.html, {
          wordwrap: false,
          selectors: [
            { selector: 'img', format: 'skip' },
            { selector: 'a', options: { ignoreHref: true } },
          ],
        })
      : '');
  return {
    text: text.slice(0, 100_000),
    truncated: text.length > 100_000,
    attachments: mail.attachments.slice(0, 100).map((a) => ({
      name: a.filename ?? '附件',
      mediaType: a.mimeType,
      size: typeof a.content === 'string' ? Buffer.byteLength(a.content) : a.content.byteLength,
    })),
  };
}
parentPort?.on('message', async (m: { id: number; bytes: Uint8Array }) => {
  try {
    parentPort!.postMessage({ id: m.id, value: await parseMail(m.bytes) });
  } catch {
    parentPort!.postMessage({ id: m.id, error: 'MAIL_WORKER_FAILED' });
  }
});
