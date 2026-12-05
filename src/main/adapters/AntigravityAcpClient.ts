import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

type RecordValue = Record<string, unknown>;
export function record(value: unknown): RecordValue | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
}

interface PendingRequest {
  resolve(value: RecordValue): void;
  reject(error: Error): void;
}

const envExclusions = /^(?:GEMINI_API_KEY|GOOGLE_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_GEMINI_BASE_URL|GOOGLE_CLOUD_QUOTA_PROJECT|AGY_ADC_AUTH|ASTERIUM_.+)$/i;
export function antigravityEnvironment(proxy?: string) {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !envExclusions.test(name)));
  if (proxy && !environment.HTTPS_PROXY && !environment.https_proxy) environment.HTTPS_PROXY = proxy;
  return environment;
}

export class AntigravityAcpClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private nextId = 0;
  private failure?: Error;
  onUpdate?: (params: RecordValue) => void;

  constructor(executable: string, cwd: string, dataDirectory: string, proxy?: string) {
    const settings = {
      useG1Credits: false,
      permissions: { deny: [
        'command(*)', 'unsandboxed(*)', 'read_file(*)', 'write_file(*)',
        'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)',
      ] },
    };
    this.child = spawn(executable, [
      '--settings', JSON.stringify(settings), 'acp', '--gemini-dir', dataDirectory,
      '--include-default-customizations=false', '--sandbox',
    ], { cwd, windowsHide: true, env: antigravityEnvironment(proxy) });
    this.child.stderr.resume();
    const lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      try {
        if (line.length > 2 * 1024 * 1024) throw new Error('ANTIGRAVITY_ACP_INVALID');
        this.receive(JSON.parse(line));
      } catch {
        this.close(new Error('ANTIGRAVITY_ACP_INVALID'));
      }
    });
    this.child.stdin.on('error', () => this.close());
    this.child.once('error', () => this.close());
    this.child.once('exit', () => this.close());
  }

  get closed() { return Boolean(this.failure); }

  request(method: string, params: RecordValue, timeout = 15_000): Promise<RecordValue> {
    if (this.failure) return Promise.reject(this.failure);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close(new Error('ANTIGRAVITY_ACP_TIMEOUT')), timeout);
      this.pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      this.write({ id, method, params });
    });
  }

  notify(method: string, params: RecordValue) {
    if (!this.closed) this.write({ method, params });
  }

  close(error = new Error('ANTIGRAVITY_ACP_CLOSED')) {
    if (this.failure) return;
    this.failure = error;
    this.child.stdin.destroy();
    this.child.kill();
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }

  private receive(value: unknown) {
    const message = record(value);
    if (!message || message.jsonrpc !== '2.0') throw new Error('ANTIGRAVITY_ACP_INVALID');
    if (typeof message.method === 'string') {
      const params = record(message.params);
      if (message.method === 'session/update' && message.id === undefined && params) {
        this.onUpdate?.(params);
      } else if (typeof message.id === 'number' || typeof message.id === 'string') {
        if (message.method === 'session/request_permission') {
          const reject = Array.isArray(params?.options)
            ? params.options.map(record).find(option => option?.kind === 'reject_once' && typeof option.optionId === 'string')
            : undefined;
          this.write({ id: message.id, result: { outcome: reject
            ? { outcome: 'selected', optionId: reject.optionId }
            : { outcome: 'cancelled' } } });
        } else {
          this.write({ id: message.id, error: { code: -32601, message: 'Method unavailable' } });
        }
      }
      return;
    }
    if (typeof message.id !== 'number') return;
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    const error = record(message.error);
    if (error) {
      const detail = typeof error.message === 'string' ? error.message : '';
      const code = /validation_required|verification required|verify your account/i.test(detail) ? 'ANTIGRAVITY_VERIFICATION_REQUIRED'
        : /auth|login|sign.in/i.test(detail) ? 'ANTIGRAVITY_LOGIN_REQUIRED'
        : /quota|rate.limit|resource.exhaust/i.test(detail) ? 'ANTIGRAVITY_QUOTA_UNAVAILABLE'
          : 'ANTIGRAVITY_ACP_REQUEST_FAILED';
      request.reject(new Error(code));
    } else {
      const result = record(message.result);
      if (result) request.resolve(result);
      else request.reject(new Error('ANTIGRAVITY_ACP_INVALID'));
    }
  }

  private write(message: RecordValue) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }
}
