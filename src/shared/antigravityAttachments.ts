import { COMMON_IMAGE_MIME_TYPES, MAX_MESSAGE_ATTACHMENT_BYTES, type AttachmentCapabilities } from './contracts/attachments';

/** UI transport support; the live ACP handshake remains authoritative at send time. */
export const ANTIGRAVITY_ATTACHMENT_CAPABILITIES: AttachmentCapabilities = {
  supportsImageInput: true, acceptedMimeTypes: [...COMMON_IMAGE_MIME_TYPES],
  maxImageBytes: MAX_MESSAGE_ATTACHMENT_BYTES, attachmentTransport: 'native_multimodal',
};
