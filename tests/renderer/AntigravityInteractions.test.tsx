import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { UserInputRow } from '../../src/renderer/components/chat/UserInputCard';
import { Composer } from '../../src/renderer/components/ui/Composer';

it('shows native defaults, optional fields and a decline control without changing regular question choices', async () => {
  const resolve = vi.fn();
  render(<UserInputRow row={{ id: 'fixture-form', sequence: 1, kind: 'user_input', requestId: 'fixture-form', canDecline: true, state: 'running', questions: [
    { id: 'strategy', prompt: 'Choose synthetic strategy', options: [{ label: 'small' }, { label: 'large' }], defaultAnswer: 'small', allowCustom: false },
    { id: 'note', prompt: 'Optional synthetic note', optional: true },
  ] }} active onResolve={resolve} />);
  expect(screen.getByRole('radio', { name: 'small' })).toBeChecked();
  expect(screen.queryByText('其他／自行填写')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '提交回答' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '暂不回答' }));
  await waitFor(() => expect(resolve).toHaveBeenCalledWith({}));
});

it('routes offered compact through ordinary native chat and keeps existing local commands separate', async () => {
  const send = vi.fn(async () => true), localCommand = vi.fn();
  render(<Composer draftKey="fixture-native-commands" placeholder="Synthetic native input" onSend={send} onSessionCommand={localCommand}
    nativeCommands={[{ name: 'compact', description: 'Official compact' }]} />);
  fireEvent.click(screen.getByRole('button', { name: '指令' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /^\/compact/ }));
  expect(screen.getByRole('textbox')).toHaveValue('/compact ');
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledWith('/compact', []));
  expect(localCommand).not.toHaveBeenCalled();
});
