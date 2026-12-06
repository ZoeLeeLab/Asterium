import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AntigravityModelPicker } from '../../src/renderer/components/ui/AntigravityModelPicker';

describe('Antigravity model picker', () => {
  it('keeps the conversation model visible after remount without requiring a catalog read', async () => {
    const list = vi.fn(async () => ({ currentModel: 'fixture-high', models: [{ model: 'fixture-high', displayName: 'Fixture High' }] }));
    window.asteriumAgents = { listAntigravityModels: list } as never;
    const change = vi.fn();
    const props = { partnerId: 'synthetic-local', currentModel: 'fixture-low', disabled: false, onChange: change };
    const view = render(<AntigravityModelPicker {...props} />);
    expect(screen.getByRole('combobox')).toHaveValue('fixture-low');
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '拉取模型' })).not.toBeInTheDocument();
    fireEvent.focus(screen.getByRole('combobox'));
    await screen.findByRole('option', { name: 'Fixture High' });
    // Metadata comes from a separate session and must not override this conversation.
    expect(screen.getByRole('combobox')).toHaveValue('fixture-low');
    expect(change).not.toHaveBeenCalled();
    view.unmount();
    render(<AntigravityModelPicker {...props} />);
    expect(screen.getByRole('combobox')).toHaveValue('fixture-low');
    expect(list).toHaveBeenCalledTimes(1);
  });
  it('loads only on demand and uses official names without inventing models', async () => {
    const list = vi.fn(async () => ({ currentModel: 'fixture-high', models: [{ model: 'fixture-high', displayName: 'Fixture High' }, { model: 'fixture-low', displayName: 'Fixture Low' }] }));
    window.asteriumAgents = { listAntigravityModels: list } as never;
    const change = vi.fn();
    render(<AntigravityModelPicker partnerId="synthetic-local" disabled={false} onChange={change} />);
    expect(list).not.toHaveBeenCalled();
    fireEvent.focus(screen.getByRole('combobox'));
    await screen.findByRole('option', { name: 'Fixture Low' });
    expect(list).toHaveBeenCalledWith({ partnerId: 'synthetic-local' });
    expect(screen.getByRole('combobox')).toHaveValue('fixture-high');
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fixture-low' } });
    expect(change).toHaveBeenCalledWith({ model: 'fixture-low' });
    fireEvent.blur(screen.getByRole('combobox'));
    fireEvent.focus(screen.getByRole('combobox'));
    expect(list).toHaveBeenCalledTimes(1);
  });
  it('preserves an old selection, reports failures and supports a fresh retry', async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ models: [] });
    window.asteriumAgents = { listAntigravityModels: list } as never;
    const change = vi.fn();
    const view = render(<AntigravityModelPicker partnerId="synthetic-local" selection={{ model: 'previous-model' }} disabled={false} onChange={change} />);
    fireEvent.focus(screen.getByRole('combobox'));
    await screen.findByText(/暂时无法读取模型列表/);
    expect(screen.getByRole('combobox')).toHaveValue('previous-model');
    fireEvent.blur(screen.getByRole('combobox'));
    fireEvent.focus(screen.getByRole('combobox'));
    await screen.findByText(/未报告可选模型/);
    expect(change).not.toHaveBeenCalled();
    view.rerender(<AntigravityModelPicker partnerId="synthetic-local" disabled={true} onChange={change} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeDisabled());
  });
});

it('uses the live catalog without another process and saves thinking independently', () => {
  const list = vi.fn(); window.asteriumAgents = { listAntigravityModels: list } as never;
  const change = vi.fn();
  render(<AntigravityModelPicker partnerId="fixture" disabled={false} onChange={change} sessionCatalog={{ models: [{ model: 'fixture-base', displayName: 'Official Fixture' }], currentModel: 'fixture-base', thinkingLevels: [{ value: 'low', displayName: 'Low' }, { value: 'high', displayName: 'High' }], currentThinkingLevel: 'high' }} />);
  fireEvent.focus(screen.getByRole('combobox', { name: '选择 Antigravity 模型' }));
  expect(list).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: '选择 Antigravity 思考强度' }), { target: { value: 'low' } });
  expect(change).toHaveBeenCalledWith({ model: 'fixture-base', thinkingLevel: 'low' });
});
