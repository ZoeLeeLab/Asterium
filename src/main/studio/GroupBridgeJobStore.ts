import { Worker } from 'node:worker_threads';
import type { GroupBridgePublicJob, GroupBridgeResult, GroupBridgeJobState } from '../../shared/groupBridge';

export interface StoredBridgeJob extends GroupBridgePublicJob {
  connectionRevision: number; result?: GroupBridgeResult; instanceId?: string;
}

// Kept as a self-contained worker program so Electron/Vite never execute SQLite on the UI/Main thread.
const workerSource = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
fs.mkdirSync(path.dirname(workerData.file), { recursive: true });
const db = new DatabaseSync(workerData.file);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, connection TEXT NOT NULL, room TEXT NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS bridge_jobs_connection_state ON jobs(connection,state); CREATE INDEX IF NOT EXISTS bridge_jobs_room ON jobs(room); CREATE TABLE IF NOT EXISTS sessions(session_key TEXT PRIMARY KEY, native_id TEXT NOT NULL);');
const terminal = new Set(['completed','failed','cancelled']);
function write(job) { db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body').run(job.jobId,job.connectionId,job.roomId,job.state,JSON.stringify(job)); return job; }
function get(id) { const row=db.prepare('SELECT body FROM jobs WHERE id=?').get(id); return row ? JSON.parse(row.body) : undefined; }
function operation(op,args) {
 if(op==='get') return get(args.id);
 if(op==='put') { const existing=get(args.job.jobId); if(existing) return existing; if(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE connection=? AND state NOT IN ('completed','failed','cancelled')").get(args.job.connectionId).n>=64) throw Error('GROUP_BRIDGE_QUEUE_FULL'); return write(args.job); }
 if(op==='list') { const where=[]; if(args.connectionId) where.push('connection=?'); if(args.activeOnly) where.push("state NOT IN ('completed','failed','cancelled')"); return db.prepare('SELECT body FROM jobs'+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY rowid').all(...(args.connectionId?[args.connectionId]:[])).map(row=>{const job=JSON.parse(row.body); if(args.compact) {delete job.result; job.input=''; delete job.claimToken;} return job;}); }
 if(op==='session') return db.prepare('SELECT native_id FROM sessions WHERE session_key=?').get(args.key)?.native_id;
 if(op==='bindSession') { const existing=db.prepare('SELECT native_id FROM sessions WHERE session_key=?').get(args.key)?.native_id; if(existing && existing!==args.nativeId) throw Error('GROUP_BRIDGE_NATIVE_THREAD_CHANGED'); db.prepare('INSERT OR IGNORE INTO sessions VALUES(?,?)').run(args.key,args.nativeId); return; }
 if(op==='change') {
  const job=get(args.id); if(!job) throw Error('GROUP_BRIDGE_JOB_NOT_FOUND');
  if(args.expected && !args.expected.includes(job.state)) throw Error('GROUP_BRIDGE_JOB_STATE_CONFLICT');
  return write({...job,...args.patch});
 }
 if(op==='result') {
  const job=get(args.id); if(!job) throw Error('GROUP_BRIDGE_JOB_NOT_FOUND');
  if(job.result) { if(JSON.stringify(job.result)!==JSON.stringify(args.result)) throw Error('GROUP_BRIDGE_RESULT_CONFLICT'); return job; }
  if(terminal.has(job.state)||job.state==='queued') throw Error('GROUP_BRIDGE_JOB_STATE_CONFLICT');
  return write({...job,state:'result_received',result:args.result});
 }
 if(op==='purgeRoom') { db.exec('BEGIN IMMEDIATE'); try { db.prepare('DELETE FROM sessions WHERE session_key IN (SELECT json_extract(body,\'$.sessionKey\') FROM jobs WHERE room=?)').run(args.roomId); db.prepare('DELETE FROM jobs WHERE room=?').run(args.roomId); db.exec('COMMIT'); } catch(error) { db.exec('ROLLBACK'); throw error; } return; }
 if(op==='prune') { db.prepare("DELETE FROM jobs WHERE state IN ('completed','failed','cancelled') AND id NOT IN (SELECT id FROM jobs ORDER BY rowid DESC LIMIT 500)").run(); return; }
 if(op==='recover') { const rows=db.prepare("SELECT body FROM jobs WHERE state IN ('accepted','running','waiting_host')").all(); for(const row of rows) write({...JSON.parse(row.body),state:'unknown'}); return; }
 if(op==='close') { db.close(); return; }
 throw Error('GROUP_BRIDGE_STORE_OPERATION_INVALID');
}
parentPort.on('message',({id,op,args})=>{try{parentPort.postMessage({id,value:operation(op,args)});}catch(error){parentPort.postMessage({id,error:/^GROUP_BRIDGE_[A-Z_]+$/.test(error.message)?error.message:'GROUP_BRIDGE_STORAGE_FAILED'});}});
`;

export class GroupBridgeJobStore {
  private worker?: Worker;
  private serial = 0;
  private closed = false;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  constructor(private readonly file: string | (() => string)) {}
  private call<T>(op: string, args: object = {}): Promise<T> {
    if (this.closed) return Promise.reject(new Error('GROUP_BRIDGE_STORE_CLOSED'));
    if (!this.worker) {
      const worker = this.worker = new Worker(workerSource, { eval: true, workerData: { file: typeof this.file === 'function' ? this.file() : this.file } });
      worker.on('message', (reply: { id: number; value?: unknown; error?: string }) => {
        const request = this.pending.get(reply.id); this.pending.delete(reply.id);
        if (reply.error) request?.reject(new Error(reply.error)); else request?.resolve(reply.value);
        if (!this.pending.size) worker.unref();
      });
      const failed = () => { for (const request of this.pending.values()) request.reject(new Error('GROUP_BRIDGE_STORAGE_FAILED')); this.pending.clear(); this.closed = true; };
      worker.on('error', failed); worker.on('exit', code => { if (code && !this.closed) failed(); });
    }
    this.worker.ref();
    return new Promise<T>((resolve, reject) => { const id = ++this.serial; this.pending.set(id, { resolve: value => resolve(value as T), reject }); this.worker!.postMessage({ id, op, args }); });
  }
  get(id: string) { return this.call<StoredBridgeJob | undefined>('get', { id }); }
  put(job: StoredBridgeJob) { return this.call<StoredBridgeJob>('put', { job }); }
  list(connectionId?: string, compact = false, activeOnly = false) { return this.call<StoredBridgeJob[]>('list', { connectionId, compact, activeOnly }); }
  session(key: string) { return this.call<string | undefined>('session', { key }); }
  bindSession(key: string, nativeId: string) { return this.call<void>('bindSession', { key, nativeId }); }
  change(id: string, patch: Partial<StoredBridgeJob>, expected?: GroupBridgeJobState[]) { return this.call<StoredBridgeJob>('change', { id, patch, expected }); }
  result(id: string, result: GroupBridgeResult) { return this.call<StoredBridgeJob>('result', { id, result }); }
  purgeRoom(roomId: string) { return this.call<void>('purgeRoom', { roomId }); }
  prune() { return this.call<void>('prune'); }
  recover() { return this.call<void>('recover'); }
  async dispose() { if (this.closed) return; if (this.worker) { await this.call('close'); this.closed = true; await this.worker.terminate(); } else this.closed = true; }
}
