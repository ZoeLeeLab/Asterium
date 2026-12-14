import { Worker } from 'node:worker_threads';
import type { MailMessage } from '../../shared/mail';
import type { StoredMailAccount } from './MailAccountStore';

export interface MailBatch {
  id: string;
  planId: string;
  revision: number;
  runId: string;
  state: string;
  createdAt: string;
  accounts: { id: string; revision: number }[];
  messages: (MailMessage & { accountId: string })[];
  remaining: number;
  result?: string;
  error?: string;
}
const program = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs'),
  path = require('node:path');
fs.mkdirSync(path.dirname(workerData.file), { recursive: true });
const db = new DatabaseSync(workerData.file);
db.exec(
  'PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS cursors(account TEXT PRIMARY KEY,validity TEXT NOT NULL,scanned INTEGER NOT NULL,reported INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS messages(account TEXT,validity TEXT,uid INTEGER,body TEXT NOT NULL,batch TEXT,PRIMARY KEY(account,validity,uid));CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY,plan TEXT NOT NULL,state TEXT NOT NULL,body TEXT NOT NULL);',
);
const save = (b) => {
  db.prepare(
    'INSERT INTO batches VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body',
  ).run(b.id, b.planId, b.state, JSON.stringify(b));
  return b;
};
const batch = (id) => {
  const r = db.prepare('SELECT body FROM batches WHERE id=?').get(id);
  return r ? JSON.parse(r.body) : undefined;
};
function op(name, a) {
  if (name === 'cursor')
    return db.prepare('SELECT validity,scanned,reported FROM cursors WHERE account=?').get(a.id);
  if (name === 'pending')
    return Object.fromEntries(
      db
        .prepare('SELECT account,COUNT(*) AS n FROM messages GROUP BY account')
        .all()
        .map((r) => [r.account, r.n]),
    );
  if (name === 'baseline') {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM messages WHERE account=?').run(a.id);
      db.prepare(
        'INSERT INTO cursors VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET validity=excluded.validity,scanned=excluded.scanned,reported=excluded.reported',
      ).run(a.id, a.validity, a.uid, a.uid);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return;
  }
  if (name === 'ingest') {
    const c = db.prepare('SELECT validity FROM cursors WHERE account=?').get(a.id);
    if (!c || c.validity !== a.validity) throw Error('MAIL_NEEDS_SYNC');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const m of a.messages)
        db.prepare('INSERT OR IGNORE INTO messages VALUES(?,?,?,?,NULL)').run(
          a.id,
          a.validity,
          m.uid,
          JSON.stringify(m),
        );
      db.prepare('UPDATE cursors SET scanned=MAX(scanned,?) WHERE account=?').run(a.uid, a.id);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return;
  }
  if (name === 'create') {
    const old = batch(a.id);
    if (old) return old;
    const active = db
      .prepare(
        "SELECT id FROM batches WHERE plan=? AND state IN ('prepared','running','uncertain','result_received','blocked','failed')",
      )
      .get(a.planId);
    if (active) throw Error('MAIL_JOB_UNCERTAIN');
    const ids = a.accounts.map((x) => x.id);
    if (!ids.length) return;
    const slots = ids.map(() => '?').join(',');
    const rows = db
      .prepare(
        'SELECT account,body FROM messages WHERE batch IS NULL AND account IN (' +
          slots +
          ") ORDER BY json_extract(body,'$.date'),uid LIMIT 20",
      )
      .all(...ids);
    if (!rows.length) return;
    const count = db
      .prepare('SELECT COUNT(*) AS n FROM messages WHERE batch IS NULL AND account IN (' + slots + ')')
      .get(...ids).n;
    const b = {
      ...a,
      state: 'prepared',
      createdAt: new Date().toISOString(),
      messages: rows.map((r) => ({ ...JSON.parse(r.body), accountId: r.account })),
      remaining: count - rows.length,
    };
    db.exec('BEGIN IMMEDIATE');
    try {
      save(b);
      for (const m of b.messages)
        db.prepare('UPDATE messages SET batch=? WHERE account=? AND validity=? AND uid=?').run(
          b.id,
          m.accountId,
          m.uidValidity,
          m.uid,
        );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return b;
  }
  if (name === 'get') return batch(a.id);
  if (name === 'list')
    return db
      .prepare(
        "SELECT body FROM batches ORDER BY CASE WHEN state IN ('completed','cancelled') THEN 1 ELSE 0 END,rowid DESC LIMIT 100",
      )
      .all()
      .map((r) => JSON.parse(r.body));
  if (name === 'plan')
    return db
      .prepare('SELECT body FROM batches WHERE plan=?')
      .all(a.id)
      .map((r) => JSON.parse(r.body));
  if (name === 'received')
    return db
      .prepare("SELECT body FROM batches WHERE state='result_received'")
      .all()
      .map((r) => JSON.parse(r.body));
  if (name === 'change') {
    const b = batch(a.id);
    if (!b) throw Error('MAIL_JOB_MISSING');
    return save({ ...b, ...a.patch });
  }
  if (name === 'complete') {
    const b = batch(a.id);
    if (!b) throw Error('MAIL_JOB_MISSING');
    if (b.state === 'completed') return b;
    if (b.state !== 'result_received') throw Error('MAIL_JOB_UNCERTAIN');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const m of b.messages) {
        db.prepare('DELETE FROM messages WHERE account=? AND validity=? AND uid=? AND batch=?').run(
          m.accountId,
          m.uidValidity,
          m.uid,
          b.id,
        );
        db.prepare('UPDATE cursors SET reported=MAX(reported,?) WHERE account=?').run(m.uid, m.accountId);
      }
      save({ ...b, state: 'completed', result: undefined });
      db.prepare(
        "DELETE FROM batches WHERE state IN ('completed','cancelled') AND id NOT IN (SELECT id FROM batches ORDER BY rowid DESC LIMIT 100)",
      ).run();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return;
  }
  if (name === 'release') {
    const b = batch(a.id);
    if (!b) throw Error('MAIL_JOB_MISSING');
    if (b.state === 'completed') return;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE messages SET batch=NULL WHERE batch=?').run(b.id);
      save({ ...b, state: 'cancelled', result: undefined });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return;
  }
  if (name === 'purge') {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM messages WHERE account=?').run(a.id);
      db.prepare('DELETE FROM cursors WHERE account=?').run(a.id);
      for (const r of db.prepare('SELECT body FROM batches').all()) {
        const b = JSON.parse(r.body);
        if (b.accounts.some((x) => x.id === a.id)) {
          const messages = b.messages.filter((m) => m.accountId !== a.id);
          if (['running', 'uncertain'].includes(b.state) && messages.length) {
            save({
              ...b,
              accounts: b.accounts.filter((x) => x.id !== a.id),
              messages,
              state: 'uncertain',
              result: undefined,
              remaining: 0,
              error: '部分账号已移除，其余邮件结果仍待核对。',
            });
          } else {
            db.prepare('UPDATE messages SET batch=NULL WHERE batch=?').run(b.id);
            db.prepare('DELETE FROM batches WHERE id=?').run(b.id);
          }
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return;
  }
  if (name === 'recover') {
    for (const r of db.prepare("SELECT body FROM batches WHERE state='running'").all())
      save({ ...JSON.parse(r.body), state: 'uncertain', error: '上次执行已中断，请确认原对话后处理。' });
    return;
  }
  if (name === 'close') {
    db.close();
    return;
  }
  throw Error('MAIL_WORKER_FAILED');
}
parentPort.on('message', (m) => {
  try {
    parentPort.postMessage({ id: m.id, value: op(m.op, m.args) });
  } catch (e) {
    parentPort.postMessage({
      id: m.id,
      error: /^MAIL_[A-Z_]+$/.test(e.message) ? e.message : 'MAIL_WORKER_FAILED',
    });
  }
});

`;
export class MailJobStore {
  private worker?: Worker;
  private serial = 0;
  private closed = false;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  constructor(private readonly file: string | (() => string)) {}
  private call<T>(op: string, args: object = {}): Promise<T> {
    if (this.closed) return Promise.reject(Error('MAIL_WORKER_FAILED'));
    if (!this.worker) {
      const worker = (this.worker = new Worker(program, {
        eval: true,
        workerData: { file: typeof this.file === 'function' ? this.file() : this.file },
      }));
      worker.on('message', (m: { id: number; value?: unknown; error?: string }) => {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p?.reject(Error(m.error));
        else p?.resolve(m.value);
        if (!this.pending.size) worker.unref();
      });
      const failed = () => {
        this.closed = true;
        for (const p of this.pending.values()) p.reject(Error('MAIL_WORKER_FAILED'));
        this.pending.clear();
      };
      worker.on('error', failed);
      worker.on('exit', (code) => {
        if (code && !this.closed) failed();
      });
    }
    this.worker.ref();
    return new Promise<T>((resolve, reject) => {
      const id = ++this.serial;
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject });
      this.worker!.postMessage({ id, op, args });
    });
  }
  cursor(id: string) {
    return this.call<{ validity: string; scanned: number; reported: number } | undefined>('cursor', { id });
  }
  pendingCounts() {
    return this.call<Record<string, number>>('pending');
  }
  baseline(id: string, validity: string, uid: number) {
    return this.call<void>('baseline', { id, validity, uid });
  }
  ingest(id: string, validity: string, uid: number, messages: MailMessage[]) {
    return this.call<void>('ingest', { id, validity, uid, messages });
  }
  create(id: string, planId: string, revision: number, runId: string, accounts: StoredMailAccount[]) {
    return this.call<MailBatch | undefined>('create', {
      id,
      planId,
      revision,
      runId,
      accounts: accounts.map((a) => ({ id: a.id, revision: a.revision })),
    });
  }
  get(id: string) {
    return this.call<MailBatch | undefined>('get', { id });
  }
  list() {
    return this.call<MailBatch[]>('list');
  }
  forPlan(id: string) {
    return this.call<MailBatch[]>('plan', { id });
  }
  received() {
    return this.call<MailBatch[]>('received');
  }
  change(id: string, patch: Partial<Pick<MailBatch, 'state' | 'result' | 'error'>>) {
    return this.call<MailBatch>('change', { id, patch });
  }
  complete(id: string) {
    return this.call<void>('complete', { id });
  }
  release(id: string) {
    return this.call<void>('release', { id });
  }
  purge(id: string) {
    return this.call<void>('purge', { id });
  }
  recover() {
    return this.call<void>('recover');
  }
  async dispose() {
    if (!this.closed && this.worker) {
      await this.call('close');
      this.closed = true;
      await this.worker.terminate();
    }
  }
}
