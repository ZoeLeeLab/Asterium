import { groupHistoryQuerySchema, type GroupHistoryQuery } from '../../shared/groupQuery';
import { STUDIO_PUBLIC_HISTORY_BUDGET, type StudioRoomMessage } from '../../shared/studioRuntime';
import { prepareExternalHistory, requireExternalMember } from './StudioExternalState';
import type { StudioRoomStore } from './StudioRoomStore';

export function publicGroupMessage(message: StudioRoomMessage) {
  return {
    messageId: message.messageId, seq: message.seq, authorType: message.authorType, authorId: message.authorId,
    createdAt: message.createdAt, status: message.status,
    ...(message.attachments?.length ? { attachments: message.attachments.map(({ id, name, mediaType, sizeBytes }) => ({ id, name, mediaType, sizeBytes })) } : {}),
    ...(message.mentions ? { mentions: message.mentions.map(({ partnerId, label, source }) => ({ partnerId, label, source })) } : {}),
    ...(message.content.length > STUDIO_PUBLIC_HISTORY_BUDGET.maxCharacters
      ? { contentRequiresChunks: true, totalCharacters: message.content.length } : { content: message.content }),
  };
}

/** Read-only facade: membership, project authority and compact public DTOs are shared by all transports. */
export class GroupQueryService {
  constructor(
    private readonly rooms: Pick<StudioRoomStore, 'listAll' | 'getRoom'>,
    private readonly projects: { run<T>(operation: () => Promise<T>): Promise<T>; assertProjectActive(projectId: string): void },
    private readonly identity: (partnerId: string) => { displayName: string; sourceMode: string } | undefined,
  ) {}

  listRooms(partnerId: string, allowedRooms?: readonly string[]) {
    return this.projects.run(async () => {
      if (!this.identity(partnerId)) throw new Error('STUDIO_MEMBERSHIP_REQUIRED');
      const rooms = await this.rooms.listAll();
      return { partnerId, rooms: rooms.flatMap(room => {
        try { this.projects.assertProjectActive(room.metadata.projectId); } catch { return []; }
        if (!room.metadata.memberIds.includes(partnerId) || (allowedRooms && !allowedRooms.includes(room.metadata.roomId))) return [];
        const membership = room.externalState?.memberships.find(item => item.partnerId === partnerId && item.active);
        return [{ roomId: room.metadata.roomId, projectId: room.metadata.projectId, name: room.metadata.name,
          membershipGeneration: membership?.membershipGeneration ?? 1, archived: Boolean(room.metadata.archived), latestSeq: room.messages.at(-1)?.seq ?? 0,
          members: room.metadata.memberIds.map(id => {
            const member = this.identity(id);
            return { partnerId: id, displayName: member?.displayName ?? '已移除伙伴', sourceMode: member?.sourceMode ?? 'unknown', participation: member?.sourceMode === 'existing_thread' ? 'external' : 'managed' };
          }), speakingMode: room.settings.speakingMode, selectedPartnerIds: [...room.settings.selectedPartnerIds], mutedPartnerIds: [...room.mutedPartnerIds],
        }];
      }) };
    });
  }

  history(partnerId: string, value: GroupHistoryQuery, allowedRooms?: readonly string[], activeOnly = false) {
    const input = groupHistoryQuerySchema.parse(value);
    return this.projects.run(async () => {
      if (!this.identity(partnerId) || (allowedRooms && !allowedRooms.includes(input.roomId))) throw new Error('STUDIO_MEMBERSHIP_REQUIRED');
      const room = await this.rooms.getRoom(input.roomId);
      if (!room) throw new Error('STUDIO_ROOM_NOT_FOUND');
      if (activeOnly && room.metadata.archived) throw new Error('STUDIO_ROOM_ARCHIVED');
      this.projects.assertProjectActive(room.metadata.projectId);
      const context = { roomId: input.roomId, partnerId, membershipGeneration: input.membershipGeneration };
      requireExternalMember(room, context);
      if (input.messageId) {
        if (input.afterSeq !== undefined || input.beforeSeq !== undefined) throw new Error('STUDIO_HISTORY_PAGE_INVALID');
        const message = room.messages.find(item => item.messageId === input.messageId);
        const offset = input.offset ?? 0, limit = input.limit ?? 16_000;
        if (limit < 256) throw new Error('STUDIO_CONTENT_PAGE_INVALID');
        if (!message || offset > message.content.length) throw new Error('STUDIO_MESSAGE_NOT_FOUND');
        let end = Math.min(offset + limit, message.content.length);
        if (end < message.content.length && /[\uD800-\uDBFF]/u.test(message.content[end - 1])) end--;
        return { messageId: message.messageId, seq: message.seq, content: message.content.slice(offset, end), nextOffset: end, complete: end === message.content.length, totalCharacters: message.content.length };
      }
      if (input.offset !== undefined) throw new Error('STUDIO_HISTORY_PAGE_INVALID');
      // Legacy selection also creates a read receipt. Use a detached receipt list, never persist or acknowledge it here.
      const detached = { ...room, externalState: room.externalState ? { ...room.externalState, reads: [...room.externalState.reads] } : undefined };
      const page = prepareExternalHistory(detached, context, { afterSeq: input.afterSeq, beforeSeq: input.beforeSeq, limit: input.limit });
      return { messages: page.messages.map(publicGroupMessage), throughSeq: page.throughSeq, latestSeq: page.latestSeq, hasOlder: page.hasOlder, hasNewer: page.hasNewer };
    });
  }
}
