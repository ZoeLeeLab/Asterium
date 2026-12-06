import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AntigravityModelPicker } from '../../src/renderer/components/ui/AntigravityModelPicker';

describe('Antigravity model picker', () => {
  it('loads only on demand and uses official names without inventing models', async () => {
    const list = vi.fn(async () => ({ currentModel: 'fixture-high', models: [{ model: 'fixture-high', displayName: 'Fixture High' }, { model: 'fixture-low', displayName: 'Fixture Low' }] }));
    window.asteriumAgents = { listAntigravityModels: list } as never;
    const change = vi.fn();
    render(<AntigravityModelPicker partnerId="synthetic-local" disabled={false} onChange={change} />);
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '拉取模型' }));
    await screen.findByRole('option', { name: 'Fixture Low' });
    expect(list).toHaveBeenCalledWith({ partnerId: 'synthetic-local' });
    expect(screen.getByRole('combobox')).toHaveValue('fixture-high');
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fixture-low' } });
    expect(change).toHaveBeenCalledWith({ model: 'fixture-low' });
  });
  it('preserves an old selection, reports failures and supports a fresh retry', async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ models: [] });
    window.asteriumAgents = { listAntigravityModels: list } as never;
    const change = vi.fn();
    const view = render(<AntigravityModelPicker partnerId="synthetic-local" selection={{ model: 'previous-model' }} disabled={false} onChange={change} />);
    fireEvent.focus(screen.getByRole('combobox'));
    await screen.findByText(/读取失败/);
    expect(screen.getByRole('combobox')).toHaveValue('previous-model');
    fireEvent.click(screen.getByRole('button', { name: '拉取模型' }));
    await screen.findByText(/未报告可选模型/);
    expect(change).not.toHaveBeenCalled();
    view.rerender(<AntigravityModelPicker partnerId="synthetic-local" disabled={true} onChange={change} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeDisabled());
  });
});
