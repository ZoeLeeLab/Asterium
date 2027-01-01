import { useEffect, useMemo, useState } from 'react';
import type { Message } from '../../../../types/domain';
import { ReplyState } from './replyState';

export function useReplyLayout(message: Message, conversation: string | undefined, complete: boolean,
  blocks: readonly {kind: string; text?: string}[]) {
  const { id, runId, authorId, content, error, runState } = message;
  const active = !!conversation && !error && runState !== 'failed' && runState !== 'cancelled';
  const source = useMemo(() => {
    if (!active) return '';
    // Use exactly the text segments displayed by the timeline, not tool payloads
    // or a possibly truncated final summary. Do not join ordinary histories.
    const hasMarkup = (text: string) => text.includes('```asterium-ui') || text.includes('`ui:<');
    if (blocks.length ? !blocks.some(b => b.kind === 'text' && b.text && hasMarkup(b.text)) : !hasMarkup(content)) return '';
    const body = blocks.length ? blocks.filter(b => b.kind === 'text').map(b => b.text).join('\n\n') : content;
    // Cap the whole reply, even across tool-separated segments.
    if ((body.match(/```asterium-ui/g)?.length ?? 0) > 8 || (body.match(/`ui:</g)?.length ?? 0) > 16) return '';
    return body;
  }, [active, content, blocks]);
  const scope = source && conversation ? JSON.stringify([conversation,id,JSON.stringify(['ui',runId,authorId]),authorId]) : '';
  // Preserve changes made while streaming. A completed replacement with the
  // same message id but different content must start from its own snapshot.
  const finalText = complete ? source : '';
  const makeState = () => scope && conversation ? new ReplyState(conversation,authorId) : null;
  const [last,setLast] = useState(() => ({scope,source:finalText,state:makeState()}));
  const reset = last.scope !== scope || (last.source && last.source !== finalText);
  const state = reset ? makeState() : last.state;
  if (reset || last.source !== finalText) setLast({scope,source:finalText,state});
  const savedSource = complete && source && /<(?:button|value|meter)\b|\bshow=/.test(source) ? source : '';
  useEffect(() => {
    if (!state || !savedSource) return;
    return state.connect(scope,savedSource);
  }, [state,scope,savedSource]);
  return state;
}
