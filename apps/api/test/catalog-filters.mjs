/**
 * The catalogue's query string. Every filter the page can send has to be
 * accepted, because one rejected parameter turns the whole results page into an
 * error card — the owner saw exactly that on the housing filters. A checkbox
 * reaches the API as `1` from the app, but a shared link can carry `true` or
 * `on`, and that used to answer 422.
 */
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 180)}`); process.exitCode = 1; }
};

const get = async (path) => {
  const response = await fetch(`${BASE}${path}`, { headers: { 'X-Forwarded-For': '203.0.113.41' } });
  let body = null;
  try { body = await response.json(); } catch { /* a body is not required for the status checks */ }
  return { status: response.status, body };
};

for (const value of ['1', 'true', 'on', 'yes']) {
  const { status, body } = await get(`/public/catalog/housing?campus=${value}`);
  check(`campus=${value} is accepted`, status === 200 && body?.ok === true, `${status} ${JSON.stringify(body?.error ?? '').slice(0, 120)}`);
}

for (const value of ['1', 'true']) {
  const { status } = await get(`/public/catalog/study-spots?wifi=${value}&quiet=${value}&power=${value}`);
  check(`study spot flags as ${value} are accepted`, status === 200, String(status));
}

const junk = await get('/public/catalog/housing?campus=maybe');
check('campus=maybe is still refused', junk.status === 422, String(junk.status));

const price = await get('/public/catalog/housing?min=1000&max=5000');
check('a price range is accepted', price.status === 200, String(price.status));

const inverted = await get('/public/catalog/housing?min=5000&max=1000');
check('an inverted price range is refused', inverted.status === 422, String(inverted.status));

const rooms = await get('/public/catalog/housing?rooms=2&furnishing=FURNISHED');
check('rooms and furnishing are accepted', rooms.status === 200, String(rooms.status));

/* The merchant's own code is not part of the public catalogue. */
const offers = await get('/public/catalog/offers?limit=5');
const codes = (offers.body?.data?.items ?? []).map((item) => item.extras?.code).filter(Boolean);
check('no offer code is published in the catalogue', codes.length === 0, JSON.stringify(codes).slice(0, 120));

console.log(`\ncatalog filters: ${passed} checks passed`);
