import { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import type { PendingMessageAttachment } from '../../shared/agentProtocol';
import type { StudioMention } from '../../shared/studioRuntime';

interface AttachmentDraft {
  text: { value: string; mentions: StudioMention[] };
  attachments: PendingMessageAttachment[];
  operation?: { kind: 'stage' } | { kind: 'send'; clearOnSubmit: boolean };
  postponedTexts?: AttachmentDraft['text'][];
}

const emptyText = { value: '', mentions: [] };
const emptyDraft: AttachmentDraft = { text: emptyText, attachments: [] };
const drafts = new Map<string, AttachmentDraft>();
const listeners = new Map<string, Set<() => void>>();

export function discardPendingAttachments(attachments: PendingMessageAttachment[]) {
  if (attachments.length) void window.asteriumAttachments?.discard(attachments.map(item => item.selectionId)).catch(() => undefined);
}

export function clearAttachmentDraft(draftKey: string) {
  const draft = drafts.get(draftKey);
  if (!draft) return;
  drafts.delete(draftKey);
  discardPendingAttachments(draft.attachments);
  listeners.get(draftKey)?.forEach(listener => listener());
}

export function useAttachmentDraft(draftKey?: string) {
  const instanceId = useId();
  const key = draftKey ?? `temporary:${instanceId}`;
  const mounted = useRef(false);
  const get = useCallback(() => drafts.get(key) ?? emptyDraft, [key]);
  const set = (draft: AttachmentDraft) => {
    if (draft.operation || draft.text.value || draft.attachments.length || draft.postponedTexts?.length) drafts.set(key, draft);
    else drafts.delete(key);
    listeners.get(key)?.forEach(listener => listener());
  };
  const subscribe = useCallback((listener: () => void) => {
    const subscriptions = listeners.get(key) ?? new Set();
    subscriptions.add(listener);
    listeners.set(key, subscriptions);
    return () => {
      subscriptions.delete(listener);
      if (!subscriptions.size) listeners.delete(key);
    };
  }, [key]);
  const draft = useSyncExternalStore(subscribe, get);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!draftKey) clearAttachmentDraft(key);
    };
  }, [draftKey, key]);

  async function stage(task: (attachments: PendingMessageAttachment[]) => Promise<PendingMessageAttachment[]>) {
    const before = get();
    if (before.operation) return;
    const operation = { kind: 'stage' } as const;
    set({ ...before, operation });
    try {
      const added = await task(before.attachments);
      const current = get();
      if (current.operation === operation) set({ ...current, attachments: [...current.attachments, ...added], operation: undefined });
      else discardPendingAttachments(added);
    } finally {
      const current = get();
      if (current.operation === operation) set({ ...current, operation: undefined });
    }
  }

  async function send(task: () => Promise<void | boolean>, clearOnSubmit = false) {
    const before = get();
    if (before.operation) return false;
    const operation = { kind: 'send', clearOnSubmit } as const;
    set({ ...before, operation, text: clearOnSubmit ? emptyText : before.text });
    let sent = false;
    try {
      sent = (await task()) !== false;
      return sent;
    } finally {
      const current = get();
      if (current.operation === operation) {
        let { text, postponedTexts } = current;
        if (clearOnSubmit && !sent) {
          // Put the failed text back with its original attachments and keep any new text for the next draft.
          if (text.value) postponedTexts = [...(postponedTexts ?? []), text];
          text = before.text;
        } else if (sent && (text === before.text || !text.value)) {
          const [nextText, ...remainingTexts] = postponedTexts ?? [];
          text = nextText ?? emptyText;
          postponedTexts = remainingTexts;
        }
        set({ text, postponedTexts, attachments: sent ? [] : current.attachments });
      }
    }
  }

  function remove(selectionId: string) {
    const current = get();
    if (current.operation) return;
    const removed = current.attachments.filter(item => item.selectionId === selectionId);
    set({ ...current, attachments: current.attachments.filter(item => item.selectionId !== selectionId) });
    discardPendingAttachments(removed);
  }

  function restorePostponedText() {
    const current = get();
    const [nextText, ...remainingTexts] = current.postponedTexts ?? [];
    if (!nextText || current.operation || current.text.value || current.attachments.length) return;
    set({ ...current, text: nextText, postponedTexts: remainingTexts });
  }

  return { ...draft, stage, send, remove, restorePostponedText, setText: (value: string, mentions: StudioMention[] = []) => set({ ...get(), text: { value, mentions } }), isMounted: () => mounted.current };
}
