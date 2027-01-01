// One pool per chat document. Visible but evicted works can be explicitly
// resumed. Crossing a viewport boundary while flinging shouldn't boot Chromium.
interface Slot {
  element: HTMLElement;
  start: () => () => void;
  pause: (paused: boolean) => void;
  dispose?: () => void;
}
const active = new Set<Slot>();
const waiting = new Set<Slot>();
function start(slot: Slot) {
  waiting.delete(slot);
  active.add(slot);
  slot.pause(false);
  slot.dispose = slot.start();
}
function release(slot: Slot) {
  waiting.delete(slot);
  active.delete(slot);
  slot.dispose?.();
  slot.dispose = undefined;
}
function fill() {
  for (const slot of waiting) {
    if (active.size >= 3) break;
    start(slot);
  }
}
export function observeFrame(slot: Slot) {
  let disconnected = false;
  let delay: ReturnType<typeof setTimeout> | undefined;
  const observer = new IntersectionObserver(entries => {
    if (disconnected) return;
    clearTimeout(delay);
    if (!entries.at(-1)?.isIntersecting) {
      release(slot);
      fill();
      return;
    }
    if (active.has(slot) || waiting.has(slot)) return;
    delay = setTimeout(() => {
      if (active.size < 3) start(slot);
      else { waiting.add(slot); slot.pause(true); }
    },100);
  });
  observer.observe(slot.element);
  return {
    resume() {
      if (!waiting.has(slot)) return;
      const oldest = [...active].find(item => !item.element.contains(document.activeElement));
      if (!oldest && active.size >= 3) return;
      if (oldest) {
        release(oldest);
        waiting.add(oldest);
        oldest.pause(true);
      }
      start(slot);
    },
    disconnect() {
      disconnected = true;
      clearTimeout(delay);
      observer.disconnect();
      release(slot);
      // Let sibling cleanups finish before allocating any replacement frames.
      if (waiting.size) queueMicrotask(fill);
    },
  };
}

// Bounded, session-only estimates. Never retain the page code here.
const heights = new Map<string,number>();
export function reserveHeight(element: HTMLElement, key: string) {
  element.style.minHeight = (heights.get(key) ?? 88) + 'px';
}
export function setHeight(element: HTMLElement, key: string, height: number) {
  heights.delete(key);
  heights.set(key,height);
  if (heights.size > 128) heights.delete(heights.keys().next().value!);
  element.style.minHeight = height + 'px';
  element.dispatchEvent(new Event('creation-resize',{bubbles:true}));
}
