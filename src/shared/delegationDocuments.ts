export const delegationDocumentFormats = ['txt', 'md', 'csv', 'json', 'pdf', 'docx', 'xlsx', 'pptx'] as const;
export type DelegationDocumentFormat = typeof delegationDocumentFormats[number];
export type DelegationBinaryDocument = 'pdf' | 'docx' | 'xlsx' | 'pptx';

export interface DelegationDocumentText {
  text: string;
  partial: boolean;
  overflow: boolean;
}

export function delegationDocumentFormat(name: string): DelegationDocumentFormat | undefined {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return name.includes('.') ? delegationDocumentFormats.find(format => format === extension) : undefined;
}

export function isDelegationBinaryDocument(format: DelegationDocumentFormat): format is DelegationBinaryDocument {
  return format === 'pdf' || format === 'docx' || format === 'xlsx' || format === 'pptx';
}
