import { useCallback, useState } from 'react';
import type { FeedbackTone } from './feedbackPresentation';

/** A local message and its tone travel together; callbacks remain stable for existing effects. */
export function useFeedbackState(defaultTone: FeedbackTone = 'error') {
  const [feedback, setFeedbackState] = useState({ message: '', tone: defaultTone });
  const setFeedback = useCallback((message: string, tone: FeedbackTone) => {
    setFeedbackState(previous => previous.message === message && previous.tone === tone ? previous : { message, tone });
  }, []);
  const setMessage = useCallback((message: string) => setFeedback(message, defaultTone), [defaultTone, setFeedback]);
  return [feedback.message, setMessage, feedback.tone, setFeedback] as const;
}
