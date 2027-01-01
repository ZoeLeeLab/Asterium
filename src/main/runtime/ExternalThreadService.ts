import { creationHostVisibleText } from './PartnerCreationInstructions';
import type { SendMessageCommand, SendMessageReceipt } from '../../shared/agentProtocol';
import { externalThreadNames, type ExternalThreadConnection, type ExternalThreadSite } from '../../shared/externalThreads';
import type { PartnerAdapter } from '../adapters/PartnerAdapter';
import { ExternalThreadAdapter } from '../adapters/ExternalThreadAdapter';
import { normalizeExternalThreadUrl } from '../adapters/ExternalThreadTransport';
import { OperitClient } from '../adapters/OperitClient';
import { RikkaHubClient } from '../adapters/RikkaHubClient';
import type { CredentialStore } from '../security/CredentialStore';
import type { RunCoordinator } from './RunCoordinator';

interface Dependencies {
  credentials: Pick<CredentialStore, 'get'>;
  runCoordinator: Pick<RunCoordinator, 'runIdempotent'>;
  startRun(adapter: PartnerAdapter, command: SendMessageCommand): Promise<SendMessageReceipt>;
}

export function createExternalThreadService({ credentials, runCoordinator, startRun }: Dependencies) {
  const connect = async (site: ExternalThreadSite) => {
    const origin = normalizeExternalThreadUrl(site.serviceUrl);
    const secret = await credentials.get(site.credentialRef);
    if (!secret) throw new Error('EXTERNAL_THREAD_CREDENTIAL_REQUIRED');
    return site.provider === 'operit' ? new OperitClient(origin, secret) : new RikkaHubClient(origin, secret);
  };

  return {
    list: async (site: ExternalThreadSite) => (await connect(site)).list(),
    read: async (connection: ExternalThreadConnection) => {
      const snapshot = await (await connect(connection)).read(connection.threadId);
      for (const item of snapshot.messages) {
        if (item.role === 'user') item.text = creationHostVisibleText(item.text);
      }
      return snapshot;
    },
    send: (connection: ExternalThreadConnection, command: SendMessageCommand) => {
      if (command.sessionId !== connection.threadId || command.attachments?.length
        || (command.route && command.route.scope !== 'single') || !command.content.text.trim()) {
        throw new Error('EXTERNAL_THREAD_TEXT_REQUIRED');
      }
      const fingerprint = JSON.stringify({ connection, command });
      return runCoordinator.runIdempotent(command.clientMessageId, fingerprint, async () => {
        const client = await connect(connection);
        return startRun(new ExternalThreadAdapter(client, connection.threadId, externalThreadNames[connection.provider]), command);
      });
    },
  };
}
