/**
 * One `IntersectionObserver` for every `FileImage` on the page, at 200 pixels past the viewport.
 * The pictures that come near it together settle in one callback, so the tickets they ask again
 * share one request, as the first asks at mount did.
 */
const settle = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

/** Settles once `el` is within 200 pixels of the viewport. Aborting `signal` stops watching it. */
export function nearViewport(el: Element, signal: AbortSignal): Promise<void> {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) settle.get(entry.target)?.();
  }, { rootMargin: '200px' });
  const watching = observer;
  return new Promise<void>((resolve) => {
    const stop = () => {
      if (settle.get(el) !== near) return;
      settle.delete(el);
      watching.unobserve(el);
    };
    const near = () => { stop(); resolve(); };
    settle.set(el, near);
    watching.observe(el);
    signal.addEventListener('abort', stop, { once: true });
  });
}
