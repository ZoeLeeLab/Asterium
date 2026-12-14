import { Worker } from 'node:worker_threads';

export interface ParsedMail {
  text: string;
  truncated: boolean;
  attachments: { name: string; mediaType: string; size?: number }[];
}
export class MailParserWorker {
  private worker?: Worker;
  private serial = 0;
  private readonly pending = new Map<
    number,
    { resolve: (v: ParsedMail) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  constructor(private readonly file: string) {}
  parse(bytes: Uint8Array): Promise<ParsedMail> {
    if (bytes.byteLength > 2 * 1024 * 1024) return Promise.reject(Error('MAIL_TOO_LARGE'));
    if (!this.worker) {
      const worker = (this.worker = new Worker(this.file));
      worker.on('message', (m: { id: number; value?: ParsedMail; error?: string }) => {
        const p = this.pending.get(m.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(m.id);
        if (m.value) p.resolve(m.value);
        else p.reject(Error('MAIL_WORKER_FAILED'));
        if (!this.pending.size) worker.unref();
      });
      worker.on('error', () => {
        void this.dispose();
      });
      worker.on('exit', () => {
        if (this.worker === worker) {
          this.worker = undefined;
          for (const p of this.pending.values()) {
            clearTimeout(p.timer);
            p.reject(Error('MAIL_WORKER_FAILED'));
          }
          this.pending.clear();
        }
      });
    }
    this.worker.ref();
    return new Promise((resolve, reject) => {
      const id = ++this.serial,
        timer = setTimeout(() => {
          void this.dispose();
        }, 15_000);
      this.pending.set(id, { resolve, reject, timer });
      this.worker!.postMessage({ id, bytes });
    });
  }
  async dispose() {
    const w = this.worker;
    this.worker = undefined;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(Error('MAIL_WORKER_FAILED'));
    }
    this.pending.clear();
    await w?.terminate();
  }
}
