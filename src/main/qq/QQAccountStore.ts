import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AtomicJsonStore,
  type AtomicJsonStorePath,
} from '../storage/AtomicJsonStore';
import type { CredentialAccess } from '../security/CredentialStore';
import {
  qqInputSchema,
  type QQBotAccount,
  type QQInput,
} from '../../shared/qq';

const storedSchema = qqInputSchema.omit({ secret: true }).extend({
  id: z.string(),
  revision: z.number().int().positive(),
  credentialRef: z.string().startsWith('qq-bot-'),
  owner: z.string().min(1).max(256).optional(),
});
export type StoredQQAccount = z.infer<typeof storedSchema>;
const fileSchema = z
  .object({ version: z.literal(1), accounts: z.array(storedSchema) })
  .strict();
export class QQAccountStore {
  private readonly store: AtomicJsonStore<z.infer<typeof fileSchema>>;
  constructor(
    filePath: AtomicJsonStorePath,
    private readonly credentials: CredentialAccess,
  ) {
    this.store = new AtomicJsonStore({
      filePath,
      empty: () => ({ version: 1, accounts: [] }),
      decode: (v) => fileSchema.parse(v),
      flush: true,
    });
  }
  async list() {
    return (await this.store.read()).accounts;
  }
  async get(id: string) {
    return (await this.list()).find((a) => a.id === id);
  }
  public(account: StoredQQAccount): QQBotAccount {
    const { credentialRef, owner, ...a } = account;
    return { ...a, configured: Boolean(credentialRef), paired: Boolean(owner) };
  }
  secret(account: StoredQQAccount) {
    return this.credentials.get(account.credentialRef);
  }
  save(input: QQInput) {
    const v = qqInputSchema.parse(input);
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        old = data.accounts.find((a) => a.id === v.id);
      if (v.id && (!old || old.revision !== v.revision))
        throw Error('QQ_CONFLICT');
      if (data.accounts.some((a) => a.id !== old?.id && a.appId === v.appId))
        throw Error('QQ_DUPLICATE_APP');
      if (!old && !v.secret) throw Error('QQ_SECRET_REQUIRED');
      if (old && old.appId !== v.appId && !v.secret)
        throw Error('QQ_SECRET_REQUIRED');
      const ref = v.secret
        ? await this.credentials.save(v.secret, old?.credentialRef)
        : old!.credentialRef;
      const { secret: _secret, ...value } = v;
      void _secret;
      const a: StoredQQAccount = {
        ...value,
        id: old?.id ?? 'qq-bot-' + randomUUID(),
        revision: (old?.revision ?? 0) + 1,
        credentialRef: ref,
        ...(old?.appId === v.appId && old.owner ? { owner: old.owner } : {}),
      };
      data.accounts = [...data.accounts.filter((x) => x.id !== a.id), a];
      await this.store.writeNow(data);
      return a;
    });
  }
  change(
    id: string,
    revision: number,
    patch: { enabled?: boolean; owner?: string | null },
  ) {
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        a = data.accounts.find((a) => a.id === id);
      if (!a || a.revision !== revision) throw Error('QQ_CONFLICT');
      if (patch.enabled !== undefined) a.enabled = patch.enabled;
      if (patch.owner === null) delete a.owner;
      else if (patch.owner) a.owner = patch.owner;
      a.revision++;
      await this.store.writeNow(data);
      return a;
    });
  }
  remove(id: string, revision: number) {
    return this.store.runExclusive(async () => {
      const data = await this.store.readNow(),
        a = data.accounts.find((a) => a.id === id);
      if (!a || a.revision !== revision) throw Error('QQ_CONFLICT');
      data.accounts = data.accounts.filter((x) => x.id !== id);
      await this.store.writeNow(data);
      await this.credentials.delete(a.credentialRef);
    });
  }
}
