// Only the trusted parent supplies the chat identity. The card can request one
// of these data operations but cannot choose its authority or an IPC channel.
export const creationFrameUrl = 'asterium-card://sandbox/view';
export const creationSourceLimit = 96 * 1024;
export const creationStateLimit = 32 * 1024;
export type CreationRequest =
  | { action: 'readText' | 'readImage' | 'list' | 'get'; target: string }
  | { action: 'writeText'; target: string; content: string };
export interface CreationContext {
  conversationId: string;
  partnerId: string;
}
export interface CreationWebApi {
  request(owner: CreationContext, input: CreationRequest): Promise<string>;
}
