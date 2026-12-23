import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * The assistant is a button on the screen, not a row in the menu (owner, 22 Dec
 * 2026). It floats above the page, it can be dragged anywhere the thumb can
 * reach, and it remembers where it was put, because a helper that moves back to
 * the same corner every time is a helper people stop moving.
 *
 * It stays out of the assistant's own page and out of the desks: a floating
 * button over a form is one more thing between a person and the field.
 */
const HIDDEN = ['/assistant', '/dashboard', '/admin', '/login', '/register', '/verify', '/reset', '/join'];
/* A listing's own page is a page you read to the end: the button sat on the
   price. It steps aside there (owner, 23 Dec 2026). */
const DETAIL = /^\/(housing|offers|transport|study-spots)\/[^/]+$/;
const KEY = 'sahl.fab.position';
const SIZE = 56;
const MARGIN = 12;

type Point = { x: number; y: number };

function clamp(point: Point): Point {
  const maxX = Math.max(MARGIN, window.innerWidth - SIZE - MARGIN);
  const maxY = Math.max(MARGIN, window.innerHeight - SIZE - MARGIN);
  return { x: Math.min(Math.max(MARGIN, point.x), maxX), y: Math.min(Math.max(MARGIN, point.y), maxY) };
}

function storedPosition(): Point | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Point;
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null;
    return clamp(parsed);
  } catch {
    return null;
  }
}

export function FloatingAssistant() {
  const { locale } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const [position, setPosition] = useState<Point | null>(() => storedPosition());
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ startX: number; startY: number; from: Point; moved: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  const hidden = HIDDEN.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`)) || DETAIL.test(location.pathname);

  const keepOnScreen = useCallback(() => {
    setPosition((current) => (current ? clamp(current) : current));
  }, []);

  useEffect(() => {
    window.addEventListener('resize', keepOnScreen);
    return () => window.removeEventListener('resize', keepOnScreen);
  }, [keepOnScreen]);

  if (hidden) return null;

  /* A phone gives the page its own scrolling, so the drag listens on the whole
     window while the finger is down rather than only on the button. */
  function down(event: React.PointerEvent<HTMLButtonElement>) {
    const box = button.current?.getBoundingClientRect();
    const from = box ? { x: box.left, y: box.top } : { x: window.innerWidth - SIZE - 24, y: window.innerHeight - SIZE - 24 };
    drag.current = { startX: event.clientX, startY: event.clientY, from, moved: false };
    setDragging(true);
    button.current?.setPointerCapture?.(event.pointerId);
  }

  function move(event: React.PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.hypot(dx, dy) < 6) return;
    current.moved = true;
    setPosition(clamp({ x: current.from.x + dx, y: current.from.y + dy }));
  }

  function up(event: React.PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    drag.current = null;
    setDragging(false);
    button.current?.releasePointerCapture?.(event.pointerId);
    if (!current) return;
    if (!current.moved) {
      navigate('/assistant');
      return;
    }
    setPosition((value) => {
      if (!value) return value;
      const settled = clamp(value);
      try {
        window.localStorage.setItem(KEY, JSON.stringify(settled));
      } catch {
        /* a browser that refuses storage still gets a working button */
      }
      return settled;
    });
  }

  const label = locale === 'ar' ? 'افتح مساعد سهل' : 'Open the SAHL assistant';
  const style = position
    ? { insetInlineStart: 'auto', insetInlineEnd: 'auto', left: `${position.x}px`, top: `${position.y}px` }
    : undefined;

  return (
    <button
      ref={button}
      type="button"
      className={`fab${dragging ? ' fab--dragging' : ''}${position ? ' fab--placed' : ''}`}
      style={style}
      aria-label={label}
      title={label}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={(event) => {
        /* The pointer sequence already decided between a drag and a tap. */
        event.preventDefault();
      }}
    >
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true">
        <path
          d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16h-5.2l-3.4 3.1c-.5.4-1.4.1-1.4-.6V16H7a2.5 2.5 0 0 1-2.5-2.5v-7Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <circle cx="9" cy="10" r="1.15" fill="currentColor" />
        <circle cx="12.4" cy="10" r="1.15" fill="currentColor" />
        <circle cx="15.8" cy="10" r="1.15" fill="currentColor" />
      </svg>
      <span className="fab__label">{locale === 'ar' ? 'مساعد سهل' : 'Ask SAHL'}</span>
    </button>
  );
}
