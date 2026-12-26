import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Mount a panel when it is about to be seen, not before.
 *
 * Every panel on a dashboard reads its own endpoint. Mounted together they hit
 * one database at the same moment: six requests turned four-second answers into
 * ten-second ones, and the page the driver was looking at sat on its loading
 * line the whole visit (owner, 25 Dec 2026). A panel below the fold waits.
 *
 * The placeholder keeps the page from jumping: it holds the height the panel is
 * expected to take until the panel replaces it.
 */
export function LazyMount({ children, minHeight = 120 }: { children: ReactNode; minHeight?: number }) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    /* No observer means an old browser: show the panel rather than hide it. */
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true);
          watcher.disconnect();
        }
      },
      /* A screenful of lead time, so the panel is usually ready by the time it
         is scrolled to. */
      { rootMargin: '600px 0px' },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  if (shown) return <>{children}</>;
  return <div ref={box} style={{ minBlockSize: `${minHeight}px` }} aria-hidden="true" />;
}
