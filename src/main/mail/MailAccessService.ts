import { z } from 'zod';
import type { SendMessageCommand } from '../../shared/agentProtocol';
import { mailReadSchema, mailSearchSchema, type MailReadInput, type MailSearchInput } from '../../shared/mail';
import type { MailAccountStore, StoredMailAccount } from './MailAccountStore';
import type { MailLogin, MailTransport } from './MailImapClient';
import { mailError } from './mailErrors';

export type MailOwner = Pick<SendMessageCommand, 'partnerId' | 'conversationId' | 'sessionId' | 'route'>;
export class MailAccessService {
  constructor(
    readonly accounts: MailAccountStore,
    readonly transport: MailTransport,
    private readonly options: {
      supportsPartner(id: string): boolean;
      validConversation(owner: MailOwner): Promise<boolean>;
    },
  ) {}
  private async owner(owner?: MailOwner) {
    if (
      owner &&
      ((owner.route && owner.route.scope !== 'single') ||
        !this.options.supportsPartner(owner.partnerId) ||
        !(await this.options.validConversation(owner)))
    )
      throw Error('MAIL_ACCESS_DENIED');
  }
  async granted(id: string, owner?: MailOwner) {
    await this.owner(owner);
    const a = await this.accounts.account(id);
    if (!a.enabled) throw Error('MAIL_ACCOUNT_PAUSED');
    if (owner && !a.partnerIds.includes(owner.partnerId)) throw Error('MAIL_ACCESS_DENIED');
    return a;
  }
  async authorized(id: string, owner?: MailOwner) {
    const a = await this.granted(id, owner);
    if (a.status === 'needs_sync') throw Error('MAIL_NEEDS_SYNC');
    return a;
  }
  async revalidate(a: StoredMailAccount, owner?: MailOwner) {
    const current = await this.authorized(a.id, owner);
    if (current.revision !== a.revision) throw Error('MAIL_REVISION_CHANGED');
  }
  async login(a: StoredMailAccount): Promise<MailLogin> {
    return { account: a, secret: await this.accounts.secret(a) };
  }
  async list(owner: MailOwner) {
    await this.owner(owner);
    return (await this.accounts.publicAccounts()).filter((a) => a.enabled && a.partnerIds.includes(owner.partnerId));
  }
  private async execute<T>(id: string, owner: MailOwner | undefined, operation: (login: MailLogin) => Promise<T>) {
    const a = await this.authorized(id, owner);
    try {
      const result = await operation(await this.login(a));
      await this.revalidate(a, owner);
      return result;
    } catch (e) {
      if (e instanceof Error && e.message === 'MAIL_NEEDS_SYNC')
        await this.accounts.status(id, 'needs_sync', mailError(e));
      throw e;
    }
  }
  search(input: MailSearchInput, owner?: MailOwner) {
    const q = mailSearchSchema.parse(input);
    return this.execute(q.accountId, owner, (login) => this.transport.search(login, q));
  }
  read(input: MailReadInput, owner?: MailOwner) {
    const q = mailReadSchema.parse(input);
    return this.execute(q.accountId, owner, (login) => this.transport.read(login, q));
  }
  async tool(name: string, args: unknown, owner: MailOwner) {
    if (name === 'mail_list_accounts') {
      z.object({}).strict().parse(args);
      return JSON.stringify(await this.list(owner));
    }
    if (name === 'mail_search') return JSON.stringify(await this.search(mailSearchSchema.parse(args), owner));
    if (name === 'mail_read') return JSON.stringify(await this.read(mailReadSchema.parse(args), owner));
    throw Error('MAIL_ACCESS_DENIED');
  }
}
