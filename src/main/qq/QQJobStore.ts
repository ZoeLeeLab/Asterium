import { Worker } from 'node:worker_threads';
import type { QQJobState } from '../../shared/qq';
import type { AutomationTarget } from '../../shared/automations';

export interface QQJob {
  id: string;
  botId: string;
  revision: number;
  target: AutomationTarget;
  senderId: string;
  messageId: string;
  text: string;
  createdAt: string;
  state: QQJobState;
  result?: string;
  runId?: string;
  sentParts: number;
  error?: string;
}
const program = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs=require('node:fs'), path=require('node:path');
fs.mkdirSync(path.dirname(workerData.file),{recursive:true});
const db=new DatabaseSync(workerData.file);
db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,bot TEXT NOT NULL,state TEXT NOT NULL,created TEXT NOT NULL,body TEXT NOT NULL);CREATE INDEX IF NOT EXISTS qq_jobs_state ON jobs(state,created)');
const get=id=>{const r=db.prepare('SELECT body FROM jobs WHERE id=?').get(id);return r?JSON.parse(r.body):undefined};
const save=b=>{db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body').run(b.id,b.botId,b.state,b.createdAt,JSON.stringify(b));return b};
db.exec("CREATE INDEX IF NOT EXISTS qq_jobs_conversation ON jobs(json_extract(body,'$.target.conversationId'))");
function op(name,a){
 if(name==='add'){
  const old=get(a.job.id);if(old)return {job:old,added:false};
  if(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE bot=? AND state NOT IN ('delivered','cancelled','failed')").get(a.job.botId).n>=100)throw Error('QQ_QUEUE_FULL');
  save(a.job);return {job:a.job,added:true};
 }
 if(name==='get')return get(a.id);
 if(name==='list')return db.prepare('SELECT body FROM jobs ORDER BY created DESC LIMIT 100').all().map(r=>JSON.parse(r.body));
 if(name==='pending')return db.prepare("SELECT body FROM (SELECT body,created,ROW_NUMBER() OVER (PARTITION BY json_extract(body,'$.target.conversationId') ORDER BY created) AS n FROM jobs WHERE state IN ('queued','result_received','result_saved')) WHERE n=1 ORDER BY created LIMIT 100").all().map(r=>JSON.parse(r.body));
 if(name==='change'){
  const b=get(a.id);if(!b||!a.from.includes(b.state))return;
  return save({...b,...a.patch});
 }
 if(name==='invalidate'){
  for(const r of db.prepare("SELECT body FROM jobs WHERE bot=? AND state NOT IN ('delivered','cancelled')").all(a.id)){
   const b=JSON.parse(r.body);save({...b,state:'cancelled',text:'',result:undefined,error:undefined});
  }return;
 }
 if(name==='purge'){db.prepare('DELETE FROM jobs WHERE bot=?').run(a.id);return;}
 if(name==='scrubConversations'){
  const query=db.prepare("SELECT body FROM jobs WHERE json_extract(body,'$.target.conversationId')=?");
  for(const id of a.ids)for(const r of query.all(id)){
   const b=JSON.parse(r.body);save({...b,state:['delivered','failed','cancelled'].includes(b.state)?b.state:'cancelled',text:'',result:undefined,senderId:'',messageId:'',error:undefined});
  }return;
 }
 if(name==='recover'){
  for(const r of db.prepare("SELECT body FROM jobs WHERE state IN ('starting','running','waiting_approval','sending')").all()){
   const b=JSON.parse(r.body);save({...b,state:'uncertain',error:'上次执行或 QQ 发送中断，结果待确认。'});
  }
  const cutoff=new Date(Date.now()-7*86400000).toISOString();
  for(const r of db.prepare("SELECT body FROM jobs WHERE state IN ('delivered','cancelled','failed') AND created<?").all(cutoff)){
   const b=JSON.parse(r.body);save({...b,text:'',result:undefined});
  }return;
 }
 if(name==='close'){db.close();return;}
 throw Error('QQ_WORKER_OPERATION');
}
parentPort.on('message',m=>{try{parentPort.postMessage({id:m.id,value:op(m.op,m.args)})}catch(e){parentPort.postMessage({id:m.id,error:e.message.startsWith('QQ_')?e.message:'QQ_STORAGE_FAILED'})}});
`;
export class QQJobStore {
  private worker?: Worker;
  private serial = 0;
  private closed = false;
  private pending = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  constructor(private readonly file: string | (() => string)) {}
  private call<T>(op: string, args: object = {}): Promise<T> {
    if (this.closed) return Promise.reject(Error('QQ_STORAGE_FAILED'));
    if (!this.worker) {
      const w = (this.worker = new Worker(program, {
        eval: true,
        workerData: {
          file: typeof this.file === 'function' ? this.file() : this.file,
        },
      }));
      w.on('message', (m: { id: number; value: unknown; error?: string }) => {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p?.reject(Error(m.error));
        else p?.resolve(m.value);
        if (!this.pending.size) w.unref();
      });
      const fail = () => {
        this.closed = true;
        for (const p of this.pending.values())
          p.reject(Error('QQ_STORAGE_FAILED'));
        this.pending.clear();
      };
      w.on('error', fail);
      w.on('exit', () => {
        if (!this.closed) fail();
      });
    }
    this.worker.ref();
    return new Promise<T>((resolve, reject) => {
      const id = ++this.serial;
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject });
      this.worker!.postMessage({ id, op, args });
    });
  }
  add(job: QQJob) {
    return this.call<{ job: QQJob; added: boolean }>('add', { job });
  }
  get(id: string) {
    return this.call<QQJob | undefined>('get', { id });
  }
  list() {
    return this.call<QQJob[]>('list');
  }
  ready() {
    return this.call<QQJob[]>('pending');
  }
  change(
    id: string,
    from: readonly QQJobState[],
    patch: Partial<
      Pick<QQJob, 'state' | 'result' | 'runId' | 'sentParts' | 'error'>
    >,
  ) {
    return this.call<QQJob | undefined>('change', { id, from, patch });
  }
  invalidate(id: string) {
    return this.call<void>('invalidate', { id });
  }
  purge(id: string) {
    return this.call<void>('purge', { id });
  }
  scrubConversations(ids: string[]) {
    return this.call<void>('scrubConversations', { ids });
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
