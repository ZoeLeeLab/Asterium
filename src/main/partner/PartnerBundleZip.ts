import { randomUUID } from 'node:crypto';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';

const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 192 * 1024 * 1024;
const MAX_FILES = 4097;

export function isPortableBundlePath(value: string) {
  return value.length <= 512 && value.split('/').every(segment => segment.length > 0 && segment.length <= 120
    && !segment.startsWith('.') && !/[. ]$/.test(segment) && !/[<>:"\\|?*]/.test(segment)
    && [...segment].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(segment));
}

export async function writePartnerBundleZip(target: string, files: Map<string, Buffer>) {
  if (path.extname(target).toLowerCase() !== '.zip') throw new Error('PARTNER_BUNDLE_EXTENSION');
  if (files.size > MAX_FILES) throw new Error('PARTNER_BUNDLE_LIMIT');
  const zip = new JSZip();
  const names = new Set<string>();
  let total = 0;
  for (const [name, file] of files) {
    validateEntryPath(name, names);
    total += file.length;
    if (total > MAX_EXTRACTED_BYTES) throw new Error('PARTNER_BUNDLE_LIMIT');
    zip.file(name, file, { createFolders: false, compression: name.endsWith('.gz') ? 'STORE' : 'DEFLATE' });
  }
  const archive = await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
  if (archive.length > MAX_ARCHIVE_BYTES) throw new Error('PARTNER_BUNDLE_LIMIT');
  const temp = path.join(path.dirname(target), '.asterium-partner-' + randomUUID() + '.tmp');
  try {
    await writeFile(temp, archive, { flag: 'wx', mode: 0o600, flush: true });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true }).catch(() => undefined);
  }
}

export async function readPartnerBundleZip(filePath: string) {
  const file = await open(filePath, 'r');
  let archive: Buffer;
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size === 0) throw new Error('PARTNER_BUNDLE_INVALID');
    if (stats.size > MAX_ARCHIVE_BYTES) throw new Error('PARTNER_BUNDLE_LIMIT');
    const bytes = Buffer.allocUnsafe(stats.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stats.size || (await file.stat()).mtimeMs !== stats.mtimeMs) throw new Error('PARTNER_BUNDLE_INVALID');
    archive = bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    fromBuffer(archive, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, value) => {
      if (error) reject(new Error('PARTNER_BUNDLE_INVALID'));
      else resolve(value);
    });
  });
  try {
    if (!zip.entryCount || zip.entryCount > MAX_FILES) throw new Error('PARTNER_BUNDLE_LIMIT');
    return await scanEntries(zip);
  } finally {
    zip.close();
  }
}

function scanEntries(zip: ZipFile) {
  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    const names = new Set<string>();
    const files = new Map<string, Buffer>();
    let total = 0;
    zip.once('error', () => reject(new Error('PARTNER_BUNDLE_INVALID')));
    zip.once('end', () => resolve(files));
    zip.on('entry', (entry: Entry) => {
      void (async () => {
        validateEntryPath(entry.fileName, names);
        const unixType = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (entry.isEncrypted() || (unixType && unixType !== 0o100000)) throw new Error('PARTNER_BUNDLE_INVALID');
        total += entry.uncompressedSize;
        if (total > MAX_EXTRACTED_BYTES || entry.fileName === 'manifest.json' && entry.uncompressedSize > 1024 * 1024) {
          throw new Error('PARTNER_BUNDLE_LIMIT');
        }
        files.set(entry.fileName, await readEntry(zip, entry));
        zip.readEntry();
      })().catch(reject);
    });
    zip.readEntry();
  });
}

async function readEntry(zip: ZipFile, entry: Entry) {
  const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) => {
    zip.openReadStream(entry, (error, value) => {
      if (error) reject(new Error('PARTNER_BUNDLE_INVALID'));
      else resolve(value);
    });
  });
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > entry.uncompressedSize) throw new Error('PARTNER_BUNDLE_LIMIT');
    chunks.push(bytes);
  }
  if (length !== entry.uncompressedSize) throw new Error('PARTNER_BUNDLE_INVALID');
  return Buffer.concat(chunks, length);
}

function validateEntryPath(name: string, names: Set<string>) {
  const normalized = name.normalize('NFC').toLowerCase();
  if (!isPortableBundlePath(name) || names.has(normalized)) throw new Error('PARTNER_BUNDLE_INVALID');
  names.add(normalized);
}
