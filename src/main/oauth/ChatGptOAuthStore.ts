import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AtomicJsonStore, type AtomicJsonStorePath } from '../storage/AtomicJsonStore';
import type { CredentialAccess } from '../security/CredentialStore';
import { CHATGPT_OAUTH_PREFIX } from '../../shared/chatGptOAuth';
import { chatGptTokensSchema } from './chatGptOidc';

const registrationSchema = z.object({ id: z.string().startsWith(CHATGPT_OAUTH_PREFIX), clientId: z.string().min(1), subject: z.string().min(1), label: z.string(), connected: z.boolean() }).strict();
const storeSchema = z.object({ version: z.literal(1), hostId: z.string(), accounts: z.array(registrationSchema) }).strict();
const sessionSchema = z.object({ tokens: chatGptTokensSchema, expiresAt: z.number(), scopes: z.array(z.string()) }).strict();
export type ChatGptRegistration = z.infer<typeof registrationSchema>;
export type ChatGptSession = z.infer<typeof sessionSchema>;

export class ChatGptOAuthStore {
  readonly storage: AtomicJsonStore<z.infer<typeof storeSchema>>;
  constructor(filePath: AtomicJsonStorePath, private readonly credentials: CredentialAccess) {
    this.storage = new AtomicJsonStore({ filePath, empty: () => ({ version: 1, hostId: `urn:uuid:${randomUUID()}`, accounts: [] }), decode: value => storeSchema.parse(value) });
  }
  async hostId() {
    return this.storage.runExclusive(async () => { const value = await this.storage.readNow(); await this.storage.writeNow(value); return value.hostId; });
  }
  async accounts() { return (await this.storage.read()).accounts; }
  private ref(id: string) {
    if (!/^chatgpt-oauth-[a-f0-9-]{36}$/.test(id)) throw new Error('CHATGPT_ACCOUNT_INVALID');
    return `oauth-session-${id}`;
  }
  async session(id: string) { const value = await this.credentials.get(this.ref(id)); return value ? sessionSchema.parse(JSON.parse(value)) : undefined; }
  async save(registration: ChatGptRegistration, session?: ChatGptSession) {
    await this.storage.runExclusive(async () => {
      const data = await this.storage.readNow();
      if (session) await this.credentials.save(JSON.stringify(sessionSchema.parse(session)), this.ref(registration.id));
      else await this.credentials.delete(this.ref(registration.id));
      data.accounts = [...data.accounts.filter(a => a.id !== registration.id), registrationSchema.parse({ ...registration, connected: Boolean(session) })];
      await this.storage.writeNow(data);
    });
  }
}
