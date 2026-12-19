import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../ui/Modal';

export interface ConnectionAction {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

export function ConnectionActionConfirmation({ action, busy, error, onCancel, onConfirm }: {
  action?: ConnectionAction;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  if (!action) return null;
  return createPortal(<Modal title={action.title} description={action.description} initialFocusRef={cancel} onClose={() => { if (!busy) onCancel(); }}>
    {error && <p data-feedback="error" role="alert" className="form-error modal-body">{error}</p>}
    <footer className="modal-footer">
      <button ref={cancel} type="button" className="secondary-button" disabled={busy} onClick={onCancel}>取消</button>
      <button type="button" className="danger-button" disabled={busy} onClick={onConfirm}>{busy ? '处理中…' : action.confirmLabel}</button>
    </footer>
  </Modal>, document.body);
}
