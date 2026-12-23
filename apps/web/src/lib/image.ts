/**
 * Local images ship as `<name>-<width>.webp` variants. This derives a `srcset`
 * from a stored URL so the browser picks a size that fits the slot, and keeps
 * a single `src` for anything that is not a local variant (uploads, avatars).
 */
export type ImageProps = {
  src: string;
  srcSet?: string;
  sizes?: string;
};

const VARIANT = /^(.*)-(\d+)\.webp$/;

export function imageProps(
  url: string,
  widths: readonly number[] = [640, 960],
  sizes = '(max-width: 700px) 92vw, 45vw',
): ImageProps {
  const match = VARIANT.exec(url);
  if (!match) return { src: url };
  const base = match[1];
  const current = Number(match[2]);
  const all = Array.from(new Set([...widths, current])).sort((a, b) => a - b);
  return {
    src: url,
    srcSet: all.map((w) => `${base}-${w}.webp ${w}w`).join(', '),
    sizes,
  };
}
