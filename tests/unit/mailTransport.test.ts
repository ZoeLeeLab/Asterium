// @vitest-environment node
import { createServer } from 'node:net';
import { once } from 'node:events';
import { ImapFlow } from 'imapflow';
import { describe, expect, it, vi } from 'vitest';
import { MailImapClient, type MailLogin } from '../../src/main/mail/MailImapClient';
import { parseMail } from '../../src/main/mail/mailParseWorker';
import { mailError } from '../../src/main/mail/mailErrors';

const login = (id = 'synthetic-account'): MailLogin => ({
  account: {
    id,
    revision: 1,
    provider: 'qq',
    email: 'fixture-qq-mail@qq.com',
    enabled: true,
    configured: true,
    status: 'ready',
    partnerIds: [],
    credentialRef: 'mail-account-synthetic',
  },
  secret: 'synthetic-secret',
});

describe('read-only mail transport', () => {
  it('uses TLS, EXAMINE and BODY.PEEK against a synthetic IMAP server without altering unread state', async () => {
    const commands: string[] = [],
      options: any[] = [],
      source = Buffer.from(
        'From: sender@example.invalid\r\nSubject: Synthetic\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSynthetic plain text',
      );
    const server = createServer((socket) => {
      socket.write('* OK [CAPABILITY IMAP4rev1 ID] synthetic IMAP ready\r\n');
      let input = '';
      socket.on('data', (chunk) => {
        input += chunk.toString();
        for (let end; (end = input.indexOf('\r\n')) >= 0;) {
          const line = input.slice(0, end);
          input = input.slice(end + 2);
          commands.push(line);
          const [tag, command] = line.split(' ');
          if (command === 'CAPABILITY') socket.write('* CAPABILITY IMAP4rev1 ID\r\n');
          else if (command === 'ID') socket.write('* ID NIL\r\n');
          else if (command === 'LIST') socket.write('* LIST (\\HasNoChildren) "/" "INBOX"\r\n');
          else if (command === 'EXAMINE')
            socket.write(
              '* FLAGS (\\Seen)\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 100] valid\r\n* OK [UIDNEXT 12] next\r\n',
            );
          else if (command === 'UID' && / SEARCH /i.test(line)) socket.write('* SEARCH 11\r\n');
          else if (command === 'UID' && /FETCH /i.test(line)) {
            if (/BODY\.PEEK/i.test(line))
              socket.write(
                Buffer.concat([
                  Buffer.from(`* 1 FETCH (UID 11 BODY[] {${source.length}}\r\n`),
                  source,
                  Buffer.from(')\r\n'),
                ]),
              );
            else
              socket.write(
                `* 1 FETCH (UID 11 FLAGS () RFC822.SIZE ${source.length} INTERNALDATE "01-Jan-2030 12:00:00 +0000" ENVELOPE ("Tue, 01 Jan 2030 12:00:00 +0000" "Synthetic" ((NIL NIL "sender" "example.invalid")) NIL NIL NIL NIL NIL NIL "<synthetic@example.invalid>"))\r\n`,
              );
          } else if (!['LOGIN', 'LOGOUT', 'CLOSE'].includes(command)) {
            socket.write(`${tag} BAD unsupported synthetic command\r\n`);
            continue;
          }
          socket.write(`${tag} OK complete\r\n`);
        }
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as { port: number }).port;
    // Only this test factory substitutes a local synthetic endpoint; production presets remain fixed TLS.
    const transport = new MailImapClient({ parse: parseMail }, (config) => {
      options.push(config);
      return new ImapFlow({ ...config, host: '127.0.0.1', port, secure: false, doSTARTTLS: false });
    });
    try {
      const a = login();
      expect(await transport.baseline(a)).toEqual({ validity: '100', uid: 11 });
      const page = await transport.search(a, { accountId: a.account.id, unread: true });
      expect(page.messages[0].unread).toBe(true);
      const body = await transport.read(a, { accountId: a.account.id, messageId: '100:11' });
      expect(body.text).toContain('Synthetic plain text');
      expect(body.unread).toBe(true);
      expect(commands.some((c) => c.includes('EXAMINE'))).toBe(true);
      expect(commands.some((c) => c.includes('BODY.PEEK'))).toBe(true);
      expect(commands.join('\n')).not.toMatch(/\b(?:SELECT|STORE|EXPUNGE|APPEND|MOVE)\b/);
      expect(
        options.every(
          (c) =>
            c.secure &&
            c.port === 993 &&
            c.host === 'imap.qq.com' &&
            c.tls.rejectUnauthorized &&
            c.disableAutoIdle &&
            c.logger === false,
        ),
      ).toBe(true);
    } finally {
      transport.stop();
      server.close();
      await once(server, 'close');
    }
  }, 15_000);
  it('limits parallel accounts to two and closes clients even when authentication fails', async () => {
    let active = 0,
      max = 0;
    const factory = vi.fn(
      () =>
        ({
          mailbox: { uidValidity: 100n, uidNext: 12 },
          connect: async () => {
            active++;
            max = Math.max(max, active);
            await new Promise((resolve) => setTimeout(resolve, 10));
          },
          getMailboxLock: async () => ({ release: () => undefined }),
          close: () => {
            active--;
          },
        }) as unknown as ImapFlow,
    );
    const transport = new MailImapClient({ parse: parseMail }, factory);
    await Promise.all(['a', 'a', 'b', 'c', 'd'].map((id) => transport.baseline(login(id))));
    expect(max).toBe(2);
    expect(active).toBe(0);
    transport.stop();
    const closed = vi.fn(),
      failed = new MailImapClient(
        { parse: parseMail },
        () =>
          ({
            connect: async () => {
              throw Object.assign(Error('server echoed synthetic-secret'), { authenticationFailed: true });
            },
            close: closed,
          }) as unknown as ImapFlow,
      );
    let error: unknown;
    try {
      await failed.baseline(login());
    } catch (e) {
      error = e;
    }
    expect(mailError(error)).not.toContain('synthetic-secret');
    expect(JSON.stringify(error)).not.toContain('synthetic-secret');
    expect(closed).toHaveBeenCalledOnce();
    failed.stop();
  });
  it('rejects stale mailbox IDs and overlarge sources before parsing', async () => {
    const parse = vi.fn(),
      client = {
        connect: async () => undefined,
        getMailboxLock: async () => ({ release: () => undefined }),
        mailbox: { uidValidity: 101n, uidNext: 12 },
        close: vi.fn(),
      } as unknown as ImapFlow;
    const transport = new MailImapClient({ parse }, () => client);
    await expect(transport.read(login(), { accountId: 'synthetic-account', messageId: '100:11' })).rejects.toThrow(
      'NEEDS_SYNC',
    );
    expect(parse).not.toHaveBeenCalled();
    transport.stop();
  });
});

it('parses HTML as plain text, skips scripts and remote images, and bounds attachment metadata', async () => {
  const body = await parseMail(
    Buffer.from(
      'From: sender@example.invalid\r\nSubject: Synthetic\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello</p><script>steal_secret()</script><img src="https://example.invalid/tracker"><a href="https://example.invalid/link">Read here</a>',
    ),
  );
  expect(body.text).toContain('Hello');
  expect(body.text).toContain('Read here');
  expect(body.text).not.toMatch(/steal_secret|tracker|https:\/\//);
  await expect(parseMail(new Uint8Array(2 * 1024 * 1024 + 1))).rejects.toThrow('TOO_LARGE');
});
