import { useEffect, useRef } from 'react';

/**
 * Scroll motion shared by the three directions: sections arrive as they enter,
 * figures count up once, and a slow parallax rides the photographs.
 *
 * Everything is transform-only. Content is never hidden while an animation is
 * on its way, and the page is complete and readable with motion switched off.
 */
export function useSceneMotion<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.dataset.motion = reduced ? 'reduced' : 'full';

    const frame = () => {
      const vh = window.innerHeight;

      node.querySelectorAll<HTMLElement>('[data-reveal]').forEach((element) => {
        if (element.dataset.shown === 'true') return;
        if (element.getBoundingClientRect().top < vh * 0.94) element.dataset.shown = 'true';
      });

      if (!reduced) {
        node.querySelectorAll<HTMLElement>('[data-parallax]').forEach((element) => {
          const speed = Number(element.dataset.parallax ?? '0.06');
          const box = element.getBoundingClientRect();
          const offset = (box.top + box.height / 2 - vh / 2) * speed;
          element.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
        });
      }

      node.querySelectorAll<HTMLElement>('[data-count]').forEach((element) => {
        if (element.dataset.counted === 'true') return;
        if (element.getBoundingClientRect().top > vh) return;
        /* No target yet means the number has not arrived: the element holds a
           dash, and writing 0 over it turned "not counted yet" into "none"
           (review, 23 Dec 2026). */
        const raw = element.dataset.to;
        if (raw === undefined || raw === '') {
          element.dataset.counted = 'true';
          return;
        }
        element.dataset.counted = 'true';
        const target = Number(raw);
        /* A figure already on the screen when the page opens is read at once:
           counting it up from zero showed "3" where the number was six, and a
           number that is still moving is a number nobody trusts (owner,
           22 Dec 2026). The animation stays for figures met by scrolling. */
        const alreadySeen = element.getBoundingClientRect().top < vh * 0.55;
        if (reduced || alreadySeen || !Number.isFinite(target) || target === 0) {
          element.textContent = String(target);
          return;
        }
        const started = performance.now();
        const step = (now: number) => {
          const progress = Math.min(1, (now - started) / 720);
          element.textContent = String(Math.round(target * (1 - Math.pow(1 - progress, 3))));
          if (progress < 1) window.requestAnimationFrame(step);
        };
        window.requestAnimationFrame(step);
      });
    };

    frame();
    window.addEventListener('scroll', frame, { passive: true });
    window.addEventListener('resize', frame);
    return () => {
      window.removeEventListener('scroll', frame);
      window.removeEventListener('resize', frame);
    };
  }, []);

  return ref;
}

export const REVEAL_CSS = `
[data-reveal] { transform: translate3d(0, 22px, 0); transition: transform 0.75s cubic-bezier(0.2, 0.75, 0.2, 1) var(--d, 0ms); }
[data-reveal][data-shown='true'] { transform: none; }
@media (prefers-reduced-motion: reduce) {
  [data-reveal] { transform: none; transition: none; }
}
`;
