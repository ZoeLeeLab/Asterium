import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AtomicJsonStore, type AtomicJsonStorePath } from '../storage/AtomicJsonStore';
import type { CredentialAccess } from '../security/CredentialStore';
import {
  mailAccountInputSchema,
  mailBriefingInputSchema,
  type MailAccount,
  type MailAccountInput,
  type MailBriefing,
  type MailBriefingInput,
  type MailReminderSelection,
} from '../../shared/mail';

export interface StoredMailAccount extends MailAccount {
  credentialRef: string;
}
interface MailFile {
  version: 1;
  accounts: StoredMailAccount[];
  briefings: MailBriefing[];
}
const accountSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    provider: z.enum(['qq', 'netease163']),
    email: z.string().email(),
    enabled: z.boolean(),
    partnerIds: z.array(z.string()),
    credentialRef: z.string().startsWith('mail-account-'),
    configured: z.boolean(),
    status: z.enum(['unchecked', 'ready', 'checking', 'error', 'needs_sync']),
    error: z.string().optional(),
    lastCheckedAt: z.string().optional(),
  })
  .strict();
const schema = z
  .object({
    version: z.literal(1),
    accounts: z.array(accountSchema),
    briefings: z.array(
      mailBriefingInputSchema.extend({
        id: z.string(),
        revision: z.number().int().positive(),
        automationId: z.string().optional(),
      }),
    ),
  })
  .strict();
export class MailAccountStore {
  private readonly store: AtomicJsonStore<MailFile>;
  constructor(
    file: AtomicJsonStorePath,
    private readonly credentials: CredentialAccess,
  ) {
    this.store = new AtomicJsonStore({
      filePath: file,
      empty: () => ({ version: 1, accounts: [], briefings: [] }),
      decode: (raw) => schema.parse(raw),
    });
  }
  snapshot() {
    return this.store.read();
  }
  async publicAccounts() {
    return (await this.snapshot()).accounts.map((value) => {
      const account: Partial<StoredMailAccount> = { ...value };
      delete account.credentialRef;
      return account as MailAccount;
    });
  }
  async account(id: string) {
    const account = (await this.snapshot()).accounts.find((a) => a.id === id);
    if (!account) throw Error('MAIL_ACCOUNT_MISSING');
    return account;
  }
  async secret(account: StoredMailAccount) {
    const secret = await this.credentials.get(account.credentialRef);
    if (!secret) throw Error('MAIL_AUTH_FAILED');
    return secret;
  }
  save(input: MailAccountInput) {
    const value = mailAccountInputSchema.parse(input);
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        previous = data.accounts.find((a) => a.id === value.id);
      if (value.id && (!previous || previous.revision !== value.revision)) throw Error('MAIL_ACCOUNT_CONFLICT');
      if (data.accounts.some((a) => a.id !== value.id && a.email.toLowerCase() === value.email.toLowerCase()))
        throw Error('MAIL_ACCOUNT_CONFLICT');
      if (
        previous &&
        (previous.provider !== value.provider || previous.email.toLowerCase() !== value.email.toLowerCase())
      )
        throw Error('MAIL_ACCOUNT_CONFLICT');
      const credentialRef = value.secret
        ? await this.credentials.save(value.secret, previous?.credentialRef)
        : previous?.credentialRef;
      if (!credentialRef) throw Error('MAIL_AUTH_FAILED');
      const account: StoredMailAccount = {
        id: previous?.id ?? 'mail-' + randomUUID(),
        revision: (previous?.revision ?? 0) + 1,
        provider: value.provider,
        email: value.email.toLowerCase(),
        enabled: value.enabled,
        partnerIds: value.partnerIds,
        credentialRef,
        configured: true,
        status: previous?.status ?? 'unchecked',
        ...(previous?.lastCheckedAt ? { lastCheckedAt: previous.lastCheckedAt } : {}),
      };
      data.accounts = data.accounts.filter((a) => a.id !== account.id);
      data.accounts.push(account);
      await this.store.writeNow(data);
      return account;
    });
  }
  status(id: string, status: MailAccount['status'], error?: string) {
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        a = data.accounts.find((a) => a.id === id);
      if (!a) return;
      a.status = status;
      a.error = error;
      if (status === 'ready') a.lastCheckedAt = new Date().toISOString();
      await this.store.writeNow(data);
    });
  }
  remove(id: string) {
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        a = data.accounts.find((a) => a.id === id);
      if (!a) return;
      data.accounts = data.accounts.filter((a) => a.id !== id);
      for (const p of data.briefings)
        if (p.accountIds.includes(id)) {
          p.accountIds = p.accountIds.filter((a) => a !== id);
          p.enabled = false;
          p.revision++;
        }
      data.briefings = data.briefings.filter((p) => p.accountIds.length);
      await this.store.writeNow(data);
      await this.credentials.delete(a.credentialRef);
    });
  }
  savePlan(input: MailBriefingInput, automationId?: string) {
    const v = mailBriefingInputSchema.parse(input);
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        old = data.briefings.find((p) => p.id === v.id);
      if (v.id && (!old || old.revision !== v.revision)) throw Error('MAIL_PLAN_CONFLICT');
      if (v.enabled && !v.consent) throw Error('MAIL_CONSENT_REQUIRED');
      for (const id of v.accountIds) {
        const a = data.accounts.find((a) => a.id === id);
        if (!a || !a.partnerIds.includes(v.target.partnerId) || (v.enabled && (!a.enabled || a.status !== 'ready')))
          throw Error('MAIL_ACCESS_DENIED');
        if (v.enabled && data.briefings.some((p) => p.id !== v.id && p.enabled && p.accountIds.includes(id)))
          throw Error('MAIL_ACCOUNT_ASSIGNED');
      }
      const plan: MailBriefing = {
        ...v,
        id: old?.id ?? 'mail-plan-' + randomUUID(),
        revision: (old?.revision ?? 0) + 1,
        times: [...v.times].sort(),
        automationId: automationId ?? old?.automationId,
      };
      data.briefings = data.briefings.filter((p) => p.id !== plan.id);
      data.briefings.push(plan);
      await this.store.writeNow(data);
      return plan;
    });
  }
  setAutomation(id: string, automationId: string) {
    return this.store.runExclusive(async () => {
      const d = await this.store.readNow(),
        p = d.briefings.find((p) => p.id === id);
      if (p) {
        p.automationId = automationId;
        await this.store.writeNow(d);
      }
    });
  }
  configureReminder(
    accountId: string,
    selection: MailReminderSelection | undefined,
    previouslyEnabled: Record<string, boolean>,
    timezone: string,
  ) {
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow();
      const account = data.accounts.find((a) => a.id === accountId);
      if (!account?.enabled) throw Error('MAIL_ACCOUNT_PAUSED');
      if (selection && (account.status !== 'ready' || !account.partnerIds.includes(selection.target.partnerId)))
        throw Error('MAIL_ACCESS_DENIED');
      const matching = selection
        ? [...data.briefings]
            .sort((a, b) => Number(b.enabled) - Number(a.enabled))
            .find((p) => p.accountIds.length === 1 && p.accountIds[0] === accountId)
        : undefined;
      const changed: MailBriefing[] = [],
        removed: MailBriefing[] = [];
      for (const plan of data.briefings) {
        if (!plan.accountIds.includes(accountId) || plan.id === matching?.id) continue;
        const remaining = plan.accountIds.filter((id) => id !== accountId);
        if (!remaining.length) {
          removed.push(plan);
          continue;
        }
        const eligible = remaining.every((id) =>
          data.accounts.some((a) => a.id === id && a.enabled && a.partnerIds.includes(plan.target.partnerId)),
        );
        changed.push({
          ...plan,
          revision: plan.revision + 1,
          accountIds: remaining,
          enabled: Boolean(previouslyEnabled[plan.id] && eligible),
        });
      }
      if (selection) {
        const plan: MailBriefing = {
          ...(matching ? { automationId: matching.automationId } : {}),
          id: matching?.id ?? 'mail-plan-' + randomUUID(),
          revision: (matching?.revision ?? 0) + 1,
          accountIds: [accountId],
          target: selection.target,
          times: [...selection.times].sort(),
          timezone,
          enabled: true,
          consent: true,
        };
        mailBriefingInputSchema.parse({
          accountIds: plan.accountIds,
          target: plan.target,
          times: plan.times,
          timezone,
          enabled: true,
          consent: true,
        });
        changed.push(plan);
      }
      const touched = new Set([...changed, ...removed].map((p) => p.id));
      data.briefings = [...data.briefings.filter((p) => !touched.has(p.id)), ...changed];
      await this.store.writeNow(data);
      return { changed, removed };
    });
  }
  pausePlan(id: string) {
    return this.store.runExclusive(async () => {
      const d = await this.store.readNow(),
        p = d.briefings.find((p) => p.id === id);
      if (p?.enabled) {
        p.enabled = false;
        p.revision++;
        await this.store.writeNow(d);
      }
    });
  }
  revisePlan(id: string) {
    return this.store.runExclusive(async () => {
      const d = await this.store.readNow(),
        p = d.briefings.find((p) => p.id === id);
      if (p) {
        p.revision++;
        await this.store.writeNow(d);
      }
    });
  }
  removePlan(id: string) {
    return this.store.runExclusive(async () => {
      const d = await this.store.readNow();
      d.briefings = d.briefings.filter((p) => p.id !== id);
      await this.store.writeNow(d);
    });
  }
}
