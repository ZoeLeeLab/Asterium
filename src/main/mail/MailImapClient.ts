import { ImapFlow, type FetchMessageObject } from 'imapflow';
import {
  MAIL_PROVIDERS,
  mailReadSchema,
  mailSearchSchema,
  type MailBody,
  type MailMessage,
  type MailPage,
  type MailReadInput,
  type MailSearchInput,
} from '../../shared/mail';
import type { StoredMailAccount } from './MailAccountStore';
import type { ParsedMail } from './MailParserWorker';
import { mailTransportError } from './mailErrors';
export interface MailLogin {
  account: StoredMailAccount;
  secret: string;
}
export interface MailTransport {
  baseline(login: MailLogin): Promise<{ validity: string; uid: number }>;
  changes(
    login: MailLogin,
    cursor: { validity: string; scanned: number },
  ): Promise<{ validity: string; uid: number; messages: MailMessage[] }>;
  search(login: MailLogin, input: MailSearchInput): Promise<MailPage>;
  read(login: MailLogin, input: MailReadInput): Promise<MailBody>;
  stop(accountId?: string): void;
}
const query = { uid: true, envelope: true, flags: true, size: true, internalDate: true } as const;
function metadata(m: FetchMessageObject, validity: string): MailMessage {
  return {
    messageId: `${validity}:${m.uid}`,
    uidValidity: validity,
    uid: m.uid,
    subject: (m.envelope?.subject ?? '无主题').slice(0, 2000),
    from: (m.envelope?.from ?? [])
      .map((a) => (a.name ? `${a.name} <${a.address ?? ''}>` : (a.address ?? '')))
      .join(', ')
      .slice(0, 2000),
    date: new Date(m.internalDate || m.envelope?.date || 0).toISOString(),
    unread: !m.flags?.has('\\Seen'),
    size: m.size ?? 0,
  };
}
export class MailImapClient implements MailTransport {
  private readonly clients = new Map<string, ImapFlow>();
  private readonly tails = new Map<string, Promise<unknown>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  private stopped = false;
  constructor(
    private readonly parser: { parse(bytes: Uint8Array): Promise<ParsedMail> },
    private readonly factory = (options: ConstructorParameters<typeof ImapFlow>[0]) => new ImapFlow(options),
  ) {}
  private using<T>(
    login: MailLogin,
    action: (client: ImapFlow, validity: string, next: number) => Promise<T>,
  ): Promise<T> {
    const id = login.account.id;
    const work = (this.tails.get(id) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        if (this.stopped) throw Error('MAIL_CONNECTION_FAILED');
        if (this.active >= 2) await new Promise<void>((resolve) => this.waiting.push(resolve));
        else this.active++;
        let client: ImapFlow | undefined;
        try {
          if (this.stopped) throw Error('MAIL_CONNECTION_FAILED');
          const preset = MAIL_PROVIDERS[login.account.provider];
          client = this.factory({
            host: preset.host,
            port: preset.port,
            secure: true,
            tls: { rejectUnauthorized: true },
            auth: { user: login.account.email, pass: login.secret },
            clientInfo: { name: 'Asterium', version: '1' },
            logger: false,
            disableAutoIdle: true,
            connectionTimeout: 15_000,
            greetingTimeout: 15_000,
            socketTimeout: 30_000,
          });
          this.clients.set(id, client);
          await client.connect();
          const lock = await client.getMailboxLock('INBOX', { readOnly: true });
          try {
            if (!client.mailbox) throw Error('MAIL_CONNECTION_FAILED');
            return await action(client, String(client.mailbox.uidValidity), client.mailbox.uidNext);
          } finally {
            lock.release();
          }
        } catch (error) {
          if (error instanceof Error && /^MAIL_[A-Z_]+$/.test(error.message)) throw error;
          // Keep only the classification; provider diagnostics can contain authentication material.
          if (error && typeof error === 'object' && 'authenticationFailed' in error && error.authenticationFailed)
            throw mailTransportError('MAIL_AUTH_FAILED');
          throw mailTransportError('MAIL_CONNECTION_FAILED');
        } finally {
          this.clients.delete(id);
          client?.close();
          const next = this.waiting.shift();
          if (next) next();
          else this.active--;
        }
      });
    this.tails.set(id, work);
    void work
      .finally(() => {
        if (this.tails.get(id) === work) this.tails.delete(id);
      })
      .catch(() => undefined);
    return work;
  }
  baseline(login: MailLogin) {
    return this.using(login, async (_client, validity, next) => ({ validity, uid: Math.max(0, next - 1) }));
  }
  changes(login: MailLogin, cursor: { validity: string; scanned: number }) {
    return this.using(login, async (client, validity, next) => {
      if (validity !== cursor.validity) throw Error('MAIL_NEEDS_SYNC');
      if (next - 1 <= cursor.scanned) return { validity, uid: cursor.scanned, messages: [] };
      const ids = await client.search({ uid: `${cursor.scanned + 1}:${next - 1}` }, { uid: true });
      const selected = (ids || [])
        .filter((id) => id > cursor.scanned && id < next)
        .sort((a, b) => a - b)
        .slice(0, 1000);
      const messages = selected.length
        ? (await client.fetchAll(selected, query, { uid: true })).map((m) => metadata(m, validity))
        : [];
      return { validity, uid: selected.length === 1000 ? selected.at(-1)! : next - 1, messages };
    });
  }
  search(login: MailLogin, input: MailSearchInput) {
    const q = mailSearchSchema.parse(input);
    return this.using(login, async (client, validity) => {
      if (q.beforeUid === 1) return { messages: [] };
      const found = await client.search(
        {
          ...(q.keyword ? { subject: q.keyword } : {}),
          ...(q.from ? { from: q.from } : {}),
          ...(q.since ? { since: q.since } : {}),
          ...(q.before ? { before: q.before } : {}),
          ...(q.unread === undefined ? {} : { seen: !q.unread }),
          ...(q.beforeUid ? { uid: `1:${q.beforeUid - 1}` } : { all: true }),
        },
        { uid: true },
      );
      const ids = (found || []).filter((id) => !q.beforeUid || id < q.beforeUid).sort((a, b) => b - a);
      const selected = ids.slice(0, q.limit),
        messages = selected.length
          ? (await client.fetchAll(selected, query, { uid: true }))
              .map((m) => metadata(m, validity))
              .sort((a, b) => b.uid - a.uid)
          : [];
      return { messages, ...(ids.length > q.limit ? { nextBeforeUid: selected.at(-1) } : {}) };
    });
  }
  read(login: MailLogin, input: MailReadInput) {
    const q = mailReadSchema.parse(input),
      match = /^(\d+):(\d+)$/.exec(q.messageId);
    if (!match) return Promise.reject(Error('MAIL_MESSAGE_MISSING'));
    return this.using(login, async (client, validity) => {
      if (validity !== match[1]) throw Error('MAIL_NEEDS_SYNC');
      const uid = Number(match[2]);
      if (!Number.isSafeInteger(uid) || uid < 1) throw Error('MAIL_MESSAGE_MISSING');
      const envelope = await client.fetchOne(String(uid), query, { uid: true });
      if (!envelope || envelope.uid !== uid) throw Error('MAIL_MESSAGE_MISSING');
      const base = metadata(envelope, validity);
      if (base.size > 2 * 1024 * 1024)
        return {
          ...base,
          text: '这封邮件较大，正文未读取，请在邮箱客户端查看原件。',
          totalCharacters: 0,
          truncated: true,
          attachments: [],
        };
      const message = await client.fetchOne(
        String(uid),
        { source: { start: 0, maxLength: 2 * 1024 * 1024 + 1 } },
        { uid: true },
      );
      if (!message || !message.source) throw Error('MAIL_MESSAGE_MISSING');
      const parsed = await this.parser.parse(message.source),
        end = Math.min(parsed.text.length, q.offset + q.limit);
      return {
        ...base,
        text: parsed.text.slice(q.offset, end),
        totalCharacters: parsed.text.length,
        ...(end < parsed.text.length ? { nextOffset: end } : {}),
        truncated: parsed.truncated || end < parsed.text.length,
        attachments: parsed.attachments,
      };
    });
  }
  stop(accountId?: string) {
    if (!accountId) this.stopped = true;
    for (const [id, client] of this.clients) if (!accountId || id === accountId) client.close();
  }
}
