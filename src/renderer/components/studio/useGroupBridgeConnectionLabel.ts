import { useEffect, useState } from 'react';

/** Only the waiting room's tiny in-memory connection DTO, never full status or history. */
export function useGroupBridgeConnectionLabel(roomId?: string, partnerId?: string, waiting = false) {
  const api = window.asteriumGroupBridge;
  const key = `${roomId}:${partnerId}`;
  const [value, setValue] = useState<{ key: string; label?: string }>();
  useEffect(() => {
    if (!waiting || !roomId || !partnerId || !api?.connectionState) return;
    let alive = true, pending = false;
    const read = async () => {
      if (pending) return;
      pending = true;
      try {
        const state = await api.connectionState!(roomId, partnerId);
        if (alive) setValue({ key, label: state.connected ? undefined : state.enabled ? '群聊宿主未连接，消息已排队' : '群聊连接已停用，请检查连接设置' });
      } catch { if (alive) setValue({ key, label: '暂时无法确认宿主连接，消息仍在排队' }); }
      finally { pending = false; }
    };
    void read();
    const timer = setInterval(() => { void read(); }, 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [api, key, roomId, partnerId, waiting]);
  return waiting && value?.key === key ? value.label : undefined;
}
