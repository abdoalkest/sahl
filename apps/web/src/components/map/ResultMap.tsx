import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * The listings on a real street map.
 *
 * OpenStreetMap's own tiles, one layer, nothing loaded that is off screen: a
 * phone on a slow connection should not fetch a city it cannot see. The
 * attribution is part of the map, not a note beside it — the tiles are free
 * because their contributors are credited (owner, 23 Dec 2026).
 */

type Point = { id: string; title: string; lat: number; lng: number; price?: string | null; to: string };

const TILE = 256;
const MAX_ZOOM = 16;
const MIN_ZOOM = 11;

const project = (lat: number, lng: number, zoom: number) => {
  const scale = TILE * 2 ** zoom;
  const x = ((lng + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
};

export function ResultMap({ points, height = 240 }: { points: Point[]; height?: number }) {
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(360);

  const layout = useMemo(() => {
    const usable = points.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
    if (usable.length === 0) return null;
    const lats = usable.map((point) => point.lat);
    const lngs = usable.map((point) => point.lng);
    const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;

    /* The tightest zoom that still holds every point inside the frame. */
    let zoom = MAX_ZOOM;
    for (; zoom > MIN_ZOOM; zoom -= 1) {
      const a = project(Math.max(...lats), Math.min(...lngs), zoom);
      const b = project(Math.min(...lats), Math.max(...lngs), zoom);
      if (Math.abs(a.x - b.x) < width - 80 && Math.abs(a.y - b.y) < height - 80) break;
    }

    const center = project(centerLat, centerLng, zoom);
    const left = center.x - width / 2;
    const top = center.y - height / 2;
    const firstTileX = Math.floor(left / TILE);
    const lastTileX = Math.floor((left + width) / TILE);
    const firstTileY = Math.floor(top / TILE);
    const lastTileY = Math.floor((top + height) / TILE);
    const tiles: Array<{ key: string; url: string; x: number; y: number }> = [];
    const max = 2 ** zoom;
    for (let x = firstTileX; x <= lastTileX; x += 1) {
      for (let y = firstTileY; y <= lastTileY; y += 1) {
        if (y < 0 || y >= max) continue;
        const wrapped = ((x % max) + max) % max;
        tiles.push({
          key: `${zoom}/${wrapped}/${y}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${y}.png`,
          x: x * TILE - left,
          y: y * TILE - top,
        });
      }
    }
    const markers = usable.map((point) => {
      const at = project(point.lat, point.lng, zoom);
      return { ...point, left: at.x - left, top: at.y - top };
    });
    return { tiles, markers };
  }, [points, width, height]);

  return (
    <div className="rmap" style={{ blockSize: height }}>
      <div className="rmap__frame" ref={(node) => { if (node && node.clientWidth && node.clientWidth !== width) setWidth(node.clientWidth); }}>
        {failed || !layout ? (
          <div className="rmap__failed">
            <p>{failed ? 'الخريطة مش متاحة' : 'مفيش مواقع على الخريطة'}</p>
          </div>
        ) : (
          <>
            {layout.tiles.map((tile) => (
              <img
                key={tile.key}
                className="rmap__tile"
                src={tile.url}
                alt=""
                loading="lazy"
                decoding="async"
                width={TILE}
                height={TILE}
                style={{ insetInlineStart: tile.x, insetBlockStart: tile.y }}
                onError={() => setFailed(true)}
              />
            ))}
            {layout.markers.map((marker) => (
              <Link
                key={marker.id}
                to={marker.to}
                className="rmap__pin"
                style={{ insetInlineStart: marker.left, insetBlockStart: marker.top }}
                title={marker.title}
                aria-label={marker.title}
              >
                <span aria-hidden="true" />
              </Link>
            ))}
          </>
        )}
        <a className="rmap__credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener">
          © مساهمو OpenStreetMap
        </a>
      </div>
    </div>
  );
}
