import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AntigravityDetectionResult } from '../../shared/agentProtocol';
import { AtomicJsonStore } from '../storage/AtomicJsonStore';

const execute = promisify(execFile);
const executableName = process.platform === 'win32' ? 'agy.exe' : 'agy';

function defaultInstallation() {
  return process.platform === 'win32'
    ? (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin', executableName))
    : path.join(homedir(), '.local', 'bin', executableName);
}

function installationsOnPath() {
  return (process.env.PATH ?? '').split(path.delimiter)
    .map(directory => directory.trim().replace(/^"(.*)"$/, '$1'))
    .filter(directory => path.isAbsolute(directory))
    .map(directory => path.join(directory, executableName));
}

export class AntigravityInstallation {
  private readonly selection: AtomicJsonStore<string | undefined>;

  constructor(private readonly appData: () => string, private readonly systemProxy: () => Promise<string | undefined>) {
    this.selection = new AtomicJsonStore({
      filePath: () => path.join(this.appData(), 'antigravity-installation.json'),
      empty: () => undefined,
      decode: value => typeof value === 'string' && path.isAbsolute(value) ? value : undefined,
    });
  }

  get dataDirectory() {
    return path.join(this.appData(), 'antigravity-acp');
  }

  async executable() {
    const candidates = new Set([await this.selection.read(), defaultInstallation(), ...installationsOnPath()]);
    for (const candidate of candidates) {
      if (!candidate) continue;
      const executable = await this.validatePath(candidate).catch(() => undefined);
      if (executable) return executable;
    }
    throw new Error('ANTIGRAVITY_NOT_FOUND');
  }

  async choose(file: string): Promise<AntigravityDetectionResult> {
    const executablePath = await this.validatePath(file);
    const version = await this.inspect(executablePath);
    await this.selection.runExclusive(() => this.selection.writeNow(executablePath));
    return this.result(executablePath, version);
  }

  async detect(): Promise<AntigravityDetectionResult> {
    const executablePath = await this.executable().catch(() => undefined);
    if (!executablePath) return { installed: false, error: '未找到 Antigravity CLI。若安装在其他目录，请点「选择 agy」，打开该目录下的 agy.exe（Windows）或 agy。' };
    try {
      return this.result(executablePath, await this.inspect(executablePath));
    } catch {
      return { installed: false, error: '当前 agy 版本不支持 ACP。请更新官方 Antigravity CLI 后重试。' };
    }
  }

  private async result(executable: string, version: string): Promise<AntigravityDetectionResult> {
    const proxy = await this.systemProxy();
    const quote = (value: string) => process.platform === 'win32'
      ? "'" + value.replaceAll("'", "''") + "'"
      : "'" + value.replaceAll("'", "'\"'\"'") + "'";
    const invoke = `${quote(executable)} acp --gemini-dir ${quote(this.dataDirectory)} --login`;
    const loginCommand = process.platform === 'win32'
      ? `${proxy ? `$env:HTTPS_PROXY = ${quote(proxy)}\n` : ''}& ${invoke}`
      : `${proxy ? `HTTPS_PROXY=${quote(proxy)} ` : ''}${invoke}`;
    return { installed: true, version, executableLabel: executable, loginCommand };
  }

  private async inspect(executable: string) {
    const options = { cwd: path.dirname(executable), timeout: 6000, windowsHide: true, maxBuffer: 128 * 1024 };
    const [version, help] = await Promise.all([
      execute(executable, ['--version'], options),
      execute(executable, ['acp', '--help'], options),
    ]);
    const release = (version.stdout + version.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?\b/)?.[0];
    if (!release || !/Agent Client Protocol \(ACP\).*stdio/i.test(help.stdout + help.stderr)) {
      throw new Error('ANTIGRAVITY_ACP_UNAVAILABLE');
    }
    return release;
  }

  private async validatePath(file: string) {
    const resolved = await realpath(file).catch(() => undefined);
    if (!resolved || !path.isAbsolute(resolved) || path.basename(resolved).toLowerCase() !== executableName
      || !(await stat(resolved).catch(() => undefined))?.isFile()) throw new Error('ANTIGRAVITY_NOT_FOUND');
    return resolved;
  }
}
