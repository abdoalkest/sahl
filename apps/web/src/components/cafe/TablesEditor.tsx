import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The tables a shop really has. A student's booking is checked against these
 * rows, so this is the number that decides whether a table is free.
 */
type Table = { id: string; label: string; seats: number; isActive: boolean };
type Row = { label: string; seats: string };

export function TablesEditor() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<Row[]>([]);
  const [seats, setSeats] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    catalogRequest<{ tables: Table[]; seats: number }>('/provider/restaurant/tables')
      .then((result) => {
        setRows(result.tables.map((table) => ({ label: table.label, seats: String(table.seats) })));
        setSeats(result.seats);
        setState('ready');
      })
      .catch(() => setState('error'));
  }, []);

  async function save() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await catalogRequest<{ tables: Table[]; seats: number }>('/provider/restaurant/tables', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tables: rows
            .filter((row) => row.label.trim().length > 0)
            .map((row) => ({ label: row.label.trim(), seats: Number(row.seats) || 0 })),
        }),
      });
      setRows(result.tables.map((table) => ({ label: table.label, seats: String(table.seats) })));
      setSeats(result.seats);
      setNotice(L('الطاولات اتحفظت، والحجز بقى بيحسب السعة دي.', 'The tables are saved, and bookings now count this room.'));
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الحفظ ما تمّش.', 'The save did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ops__section">
      <div className="ops__sectionhead">
        <h2 className="ops__sectiontitle">{L('الطاولات', 'The tables')}</h2>
        <p className="ops__sectionnote">
          {L(
            'حدد طاولاتك وكام كرسي في كل واحدة. الحجز بيتأكد من السعة دي بالظبط، والطاولة الواحدة مش بتتاخد مرتين في نفس الوقت.',
            'Set your tables and how many chairs each one has. A booking is checked against this room, and one table is never given out twice at the same time.',
          )}
        </p>
      </div>

      {state === 'error' && <p className="ops__error">{L('مش قادرين نقرا الطاولات.', 'Could not read the tables.')}</p>}
      {state === 'loading' && <p className="ops__state-line">{L('بنقرا طاولاتك', 'Reading your tables')}</p>}

      {state === 'ready' && (
        <>
          <div className="tables__list">
            {rows.length === 0 && <p className="ops__rowmeta">{L('مفيش طاولات لسه، وضيف واحدة عشان الطلبة يقدروا يحجزوا.', 'No tables yet. Add one so students can book.')}</p>}
            {rows.map((row, index) => (
              <div className="tables__row" key={index}>
                <label className="tables__field">
                  <span>{L('اسم الطاولة', 'Table name')}</span>
                  <input
                    value={row.label}
                    maxLength={40}
                    onChange={(event) => setRows(rows.map((item, at) => (at === index ? { ...item, label: event.target.value } : item)))}
                  />
                </label>
                <label className="tables__field tables__field--seats">
                  <span>{L('كراسي', 'Chairs')}</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={row.seats}
                    onChange={(event) => setRows(rows.map((item, at) => (at === index ? { ...item, seats: event.target.value } : item)))}
                  />
                </label>
                <button type="button" className="tables__remove" onClick={() => setRows(rows.filter((_, at) => at !== index))}>
                  {L('شيل', 'Remove')}
                </button>
              </div>
            ))}
          </div>

          <div className="tables__foot">
            <p className="ops__rowmeta">
              {L(
                `${rows.length} طاولة · ${seats} كرسي في الوقت الواحد`,
                `${rows.length} table${rows.length === 1 ? '' : 's'} · ${seats} seats at one sitting`,
              )}
            </p>
            <div className="cluster">
              {rows.length < 40 && (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setRows([...rows, { label: `T${rows.length + 1}`, seats: '2' }])}
                >
                  {L('ضيف طاولة', 'Add a table')}
                </Button>
              )}
              <Button type="button" loading={busy} onClick={() => void save()}>
                {L('احفظ الطاولات', 'Save the tables')}
              </Button>
            </div>
          </div>
          {notice && <p className="ops__notice">{notice}</p>}
          {error && <p className="ops__error">{error}</p>}
        </>
      )}
    </section>
  );
}
