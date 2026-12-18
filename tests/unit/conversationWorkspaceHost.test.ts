import { expect, it, vi } from 'vitest';
import { AdapterHost } from '../../src/main/AdapterHost';
import type { PartnerAdapter } from '../../src/main/adapters/PartnerAdapter';

it('releases only this conversation native writer and cache, including an adapter that failed before binding', async () => {
  const host = new AdapterHost();
  const a = { dispose: vi.fn(async () => undefined) } as unknown as PartnerAdapter;
  const b = { dispose: vi.fn(async () => undefined) } as unknown as PartnerAdapter;
  host.set('old-cwd', a); host.set('other-chat', b);
  host.trackConversation('partner', 'one', a); host.trackConversation('partner', 'two', b);
  host.bindSession('partner', 'one', 'native-one', a);
  host.bindRun('running', a);
  await expect(host.releaseConversation('partner', 'one')).rejects.toThrow('BUSY');
  expect(a.dispose).not.toHaveBeenCalled();
  host.releaseRun('running');
  await host.releaseConversation('partner', 'one');
  expect(a.dispose).toHaveBeenCalledOnce(); expect(b.dispose).not.toHaveBeenCalled();
  expect(host.get('old-cwd')).toBeUndefined(); expect(host.get('other-chat')).toBe(b);
  expect(host.adapterForSession('partner', 'one', 'native-one')).toBeUndefined();
  await host.releaseConversation('partner', 'two');
  expect(b.dispose).toHaveBeenCalledOnce();
});
