import { open, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function readClaudeSessionFile(selectedPath: string, claudeProjectsRoot = path.join(os.homedir(), '.claude', 'projects')) {
  const root = await realpath(claudeProjectsRoot);
  const sessionFilePath = await realpath(selectedPath);
  const relative = path.relative(root, sessionFilePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.extname(sessionFilePath).toLowerCase() !== '.jsonl') throw new Error('INVALID_CLAUDE_SESSION_FILE');
  const sessionId = path.basename(sessionFilePath, '.jsonl');
  if (!isUuid(sessionId)) throw new Error('INVALID_CLAUDE_SESSION_FILE');
  const handle = await open(sessionFilePath, 'r');
  try {
    // A resumed session can change CWD while its initial header stays unchanged.
    // Read backwards asynchronously, keeping bounded records rather than loading a long transcript.
    let position = (await handle.stat()).size, scanned = 0, pending = Buffer.alloc(0);
    const maxRecordBytes = 4 * 1024 * 1024, maxScanBytes = 16 * 1024 * 1024;
    while (position > 0 && scanned < maxScanBytes) {
      const length = Math.min(position, 64 * 1024);
      position -= length; scanned += length;
      const chunk = Buffer.alloc(length);
      const { bytesRead } = await handle.read(chunk, 0, length, position);
      if (bytesRead !== length) throw new Error('CLAUDE_SESSION_CHANGED');
      const data = Buffer.concat([chunk, pending]);
      let end = data.length;
      for (let index = data.length - 1; index >= 0; index--) {
        if (data[index] !== 10 && !(position === 0 && index === 0)) continue;
        const start = data[index] === 10 ? index + 1 : 0;
        const bytes = data.subarray(start, end); end = index;
        if (bytes.length > maxRecordBytes) throw new Error('CLAUDE_SESSION_METADATA_TOO_LARGE');
        const line = bytes.toString('utf8').trim();
        if (!line) continue;
        let value: unknown;
        try { value = JSON.parse(line); } catch { throw new Error('CLAUDE_SESSION_CHANGED'); }
        if (!isRecord(value) || typeof value.cwd !== 'string') continue;
        if (typeof value.sessionId !== 'string' || value.sessionId.toLowerCase() !== sessionId.toLowerCase() || !path.isAbsolute(value.cwd)) throw new Error('INVALID_CLAUDE_SESSION_FILE');
        return { sessionId, sessionFilePath, workingDirectory: await realpath(value.cwd) };
      }
      pending = data.subarray(0, Math.max(0, end));
      if (pending.length > maxRecordBytes) throw new Error('CLAUDE_SESSION_METADATA_TOO_LARGE');
    }
    throw new Error('INVALID_CLAUDE_SESSION_FILE');
  } finally {
    await handle.close();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
