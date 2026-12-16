export interface QQInbound {
  messageId: string;
  senderId: string;
  kind: string;
  content: string;
  timestamp: string;
  hasAttachments: boolean;
}
export interface QQReply {
  targetId: string;
  msgId: string;
  part: number;
}
export interface QQConnection {
  send(reply: QQReply, text: string, signal: AbortSignal): Promise<void>;
  stop(): Promise<void>;
}
export interface QQTransport {
  connect(input: {
    id: string;
    appId: string;
    secret: string;
    signal: AbortSignal;
    receive(message: QQInbound): Promise<void>;
    status(state: 'connecting' | 'connected' | 'disconnected' | 'error'): void;
  }): Promise<QQConnection>;
}
