import { useState } from 'react';

/**
 * An image that fails is a shape, not a broken box.
 *
 * A phone on a weak connection, a removed file or a listing whose picture was
 * never uploaded all produce the same browser glyph: a torn icon in a grey
 * square, which reads as a broken site. This draws the brand's own surface
 * instead, with the listing's first letter, and keeps the layout identical
 * (review, 23 Dec 2026).
 */
export function SafeImage({
  src,
  alt,
  className,
  fallbackClassName,
  label,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  label?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span
        className={`safe-image ${fallbackClassName ?? ''} ${className ?? ''}`}
        role="img"
        aria-label={alt}
        data-fallback="true"
      >
        <span aria-hidden="true">{label ?? alt.trim().charAt(0) ?? '·'}</span>
      </span>
    );
  }
  return <img className={className} src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}
