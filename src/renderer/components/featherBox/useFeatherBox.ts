import { useEffect, useRef, useState } from 'react';
import type { FeatherBoxSave } from '../../../shared/featherBox';

export function useFeatherBox() {
  const bridge = window.asteriumFeatherBox;
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);
  const noticeTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(noticeTimer.current);
    };
  }, []);

  const save = async (input: FeatherBoxSave) => {
    if (!bridge) return;
    const added = await bridge.add(input).then(() => true, () => false);
    if (!mounted.current) return;
    if (added) setRevision(current => current + 1);
    window.clearTimeout(noticeTimer.current);
    setNotice(added ? '已收入片羽匣' : '收藏失败，请重试。');
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2300);
  };

  return { bridge, revision, notice, save };
}
