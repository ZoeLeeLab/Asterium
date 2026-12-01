import type { DelegationBinaryDocument, DelegationDocumentFormat, DelegationDocumentText } from '../../shared/delegationDocuments';
import { isDelegationBinaryDocument } from '../../shared/delegationDocuments';
import { MAX_MESSAGE_ATTACHMENT_BYTES } from '../../shared/agentProtocol';

export const DELEGATION_TEXT_BUDGET = 40_000;
export type ExtractDelegationDocument = (format: DelegationBinaryDocument, bytes: Uint8Array, budget: number, signal: AbortSignal) => Promise<DelegationDocumentText>;

export function validateDelegationDocumentSize(format: DelegationDocumentFormat, bytes: number) {
  const limit = isDelegationBinaryDocument(format) ? MAX_MESSAGE_ATTACHMENT_BYTES : 160_000;
  if (bytes > limit) throw new Error('DELEGATION_ATTACHMENT_UNSUPPORTED');
}

export async function readDelegationDocument(format: DelegationDocumentFormat, bytes: Uint8Array, budget: number,
  extract: ExtractDelegationDocument | undefined, signal: AbortSignal): Promise<Pick<DelegationDocumentText, 'text' | 'partial'>> {
  validateDelegationDocumentSize(format, bytes.byteLength);
  if (!isDelegationBinaryDocument(format)) {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), partial: false };
  }
  signal.throwIfAborted();
  if (budget <= 0) throw new Error('DELEGATION_TEXT_LIMIT');
  if (!extract) throw new Error('DELEGATION_DOCUMENT_UNREADABLE');
  let result: DelegationDocumentText;
  try {
    result = await extract(format, bytes, budget, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.message === 'DELEGATION_DOCUMENT_TIMEOUT') throw error;
    throw new Error('DELEGATION_DOCUMENT_UNREADABLE', { cause: error });
  }
  signal.throwIfAborted();
  if (result.overflow || result.text.length > budget) throw new Error('DELEGATION_TEXT_LIMIT');
  if (!result.text.trim()) throw new Error('DELEGATION_DOCUMENT_NO_TEXT');
  return { text: result.text, partial: result.partial };
}
