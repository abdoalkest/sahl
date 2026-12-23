import { useLocale } from '../../i18n/LocaleContext';

/**
 * Charts drawn by hand in SVG.
 *
 * No chart library: the whole page is already a few hundred kilobytes, and a
 * dependency that ships its own layout engine would cost more than these four
 * shapes. Every chart is a plain <svg> with a viewBox, so it scales to the
 * column it sits in with no horizontal scrolling at 390, and it reserves its
 * own height so nothing below it jumps when the numbers arrive.
 *
 * The time axis reads right to left in Arabic and left to right in English: a
 * chart is read in the direction of the page, not against it.
 */

const GREEN = '#0e7357';
const GREEN_SOFT = 'rgba(14, 115, 87, 0.14)';
const ORANGE = '#c2571a';
const GRID = '#e8e4db';
const INK = '#4a463f';

type Point = { day: string; orders: number; revenue: string };

function dayLabel(day: string, locale: 'ar' | 'en'): string {
  const date = new Date(`${day}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: '2-digit', month: 'short' }).format(date);
}

/** The fourteen-day line: money as an area, orders as a line over it. */
export function TimeSeriesChart({ points, locale: forced }: { points: Point[]; locale?: 'ar' | 'en' }) {
  const { locale: ui } = useLocale();
  const locale = forced ?? ui;
  const ar = locale === 'ar';
  const revenue = points.map((point) => Number(point.revenue) || 0);
  const orders = points.map((point) => point.orders);
  const maxRevenue = Math.max(...revenue, 1);
  const maxOrders = Math.max(...orders, 1);
  const empty = points.every((point) => point.orders === 0 && Number(point.revenue) === 0);

  const W = 340;
  const H = 150;
  const padX = 22;
  const padTop = 26;
  const padBottom = 26;
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBottom;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;
  /* Oldest first in the data, right-most in Arabic. */
  const x = (index: number) => (ar ? W - padX - index * stepX : padX + index * stepX);
  const yRevenue = (value: number) => padTop + plotH - (value / maxRevenue) * plotH;
  const yOrders = (value: number) => padTop + plotH - (value / maxOrders) * plotH;

  if (empty) {
    return (
      <p className="chart__empty">
        {ar ? 'مفيش بيانات في آخر ١٤ يوم.' : 'No data in the last 14 days.'}
      </p>
    );
  }

  const areaPath = [
    `M ${x(0)} ${padTop + plotH}`,
    ...points.map((point, index) => `L ${x(index)} ${yRevenue(revenue[index] ?? 0)}`),
    `L ${x(points.length - 1)} ${padTop + plotH}`,
    'Z',
  ].join(' ');
  const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${yOrders(point.orders)}`).join(' ');
  const ticks = [0, Math.floor(points.length / 2), points.length - 1];
  /* Three values only: zero, half and the top of the money axis. A chart with
     no scale is a shape, not a reading (review, 23 Dec 2026). */
  const valueTicks = [0, maxRevenue / 2, maxRevenue];
  const valueX = ar ? W - 2 : 2;
  const valueAnchor = ar ? 'end' : 'start';

  return (
    <div className="chart">
      <div className="chart__legend">
        <span><i style={{ background: GREEN }} />{ar ? 'المبيعات' : 'Sales'}</span>
        <span><i style={{ background: ORANGE }} />{ar ? 'الطلبات' : 'Orders'}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart__svg" role="img" aria-label={ar ? 'الطلبات والمبيعات آخر ١٤ يوم' : 'Orders and sales over the last 14 days'}>
        <line x1={padX} y1={padTop + plotH} x2={W - padX} y2={padTop + plotH} stroke={GRID} strokeWidth="1" />
        {valueTicks.map((value, index) => (
          <text key={`v${index}`} x={valueX} y={yRevenue(value) - 3} textAnchor={valueAnchor} fontSize="8" fill={INK}>
            {new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { maximumFractionDigits: 0 }).format(value)}
          </text>
        ))}
        <path d={areaPath} fill={GREEN_SOFT} />
        <path d={linePath} fill="none" stroke={ORANGE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {ticks.map((index) => (
          <text key={index} x={Math.min(Math.max(x(index), 16), W - 16)} y={H - 8} textAnchor="middle" fontSize="9" fill={INK}>
            {dayLabel(points[index]?.day ?? '', locale)}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** Vertical columns, one per status, with the count over each column. */
export function ColumnChart({
  rows,
  colors,
  locale: forced,
  ariaLabel,
}: {
  rows: Array<{ key: string; label: string; value: number }>;
  colors?: Record<string, string>;
  locale?: 'ar' | 'en';
  ariaLabel: string;
}) {
  const { locale: ui } = useLocale();
  const locale = forced ?? ui;
  const ar = locale === 'ar';
  const max = Math.max(...rows.map((row) => row.value), 1);
  const empty = rows.every((row) => row.value === 0);
  const W = 340;
  const H = 150;
  const padTop = 16;
  const padBottom = 30;
  const plotH = H - padTop - padBottom;
  const gap = 10;
  const barW = (W - gap * (rows.length + 1)) / Math.max(rows.length, 1);
  /* Right-most first in Arabic. */
  const order = ar ? [...rows].reverse() : rows;

  if (empty) {
    return <p className="chart__empty">{ar ? 'مفيش بيانات في آخر ١٤ يوم.' : 'No data in the last 14 days.'}</p>;
  }

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart__svg" role="img" aria-label={ariaLabel}>
        <line x1="0" y1={padTop + plotH} x2={W} y2={padTop + plotH} stroke={GRID} strokeWidth="1" />
        {order.map((row, index) => {
          const height = (row.value / max) * plotH;
          const left = gap + index * (barW + gap);
          return (
            <g key={row.key}>
              <rect x={left} y={padTop + plotH - height} width={barW} height={height} rx="3" fill={colors?.[row.key] ?? GREEN} />
              <text x={left + barW / 2} y={padTop + plotH - height - 5} textAnchor="middle" fontSize="9" fill={INK}>
                {row.value}
              </text>
              <text x={left + barW / 2} y={H - 10} textAnchor="middle" fontSize="8" fill={INK}>
                {row.label.length > 12 ? `${row.label.slice(0, 11)}…` : row.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Horizontal bars for a short list: a business and its number. */
export function BarList({
  rows,
  locale: forced,
  ariaLabel,
}: {
  rows: Array<{ key: string; label: string; value: number; hint?: string }>;
  locale?: 'ar' | 'en';
  ariaLabel: string;
}) {
  const { locale: ui } = useLocale();
  const locale = forced ?? ui;
  const ar = locale === 'ar';
  const max = Math.max(...rows.map((row) => row.value), 1);
  if (rows.length === 0) {
    return <p className="chart__empty">{ar ? 'مفيش بيانات في آخر ١٤ يوم.' : 'No data in the last 14 days.'}</p>;
  }
  return (
    <ul className="barlist" aria-label={ariaLabel}>
      {rows.map((row) => (
        <li key={row.key}>
          <span className="barlist__label">{row.label}</span>
          <span className="barlist__track">
            <span className="barlist__fill" style={{ width: `${Math.max((row.value / max) * 100, 2)}%` }} />
          </span>
          <span className="barlist__value">{row.hint ?? row.value}</span>
        </li>
      ))}
    </ul>
  );
}
