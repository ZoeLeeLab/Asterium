import type { MouseEvent, ReactNode } from 'react';

export function SelectableMessageText({ children, className, onSelection }: {
  children: ReactNode;
  className?: string;
  onSelection?: (text: string, x: number, y: number) => void;
}) {
  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || !onSelection) return;
    const selection = window.getSelection();
    const container = event.currentTarget;
    if (!selection || selection.isCollapsed || !selection.anchorNode || !selection.focusNode
      || !container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) return;
    const text = selection.toString();
    if (!text.trim()) return;
    event.preventDefault();
    onSelection(text, event.clientX, event.clientY);
  };

  return <div className={className} onContextMenu={onSelection ? handleContextMenu : undefined}>{children}</div>;
}
