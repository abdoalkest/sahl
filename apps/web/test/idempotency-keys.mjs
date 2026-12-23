/**
 * One key per piece of work.
 *
 * A retry after a dropped connection has to carry the key of the attempt it is
 * retrying, or the platform ends up with two orders. A second order that
 * happens later is different work and must get its own key, and changing the
 * body is different work by construction.
 */
import { keyFor, settle, forgetAll, isStillProcessing } from '../src/lib/idempotency.ts';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

forgetAll();
const body = JSON.stringify({ offerId: 'offer-1', quantity: 2 });

const first = keyFor('POST', '/orders', body);
const retry = keyFor('POST', '/orders', body);
check('a retry of the same request reuses the key', first === retry, `${first} vs ${retry}`);

const other = keyFor('POST', '/orders', JSON.stringify({ offerId: 'offer-1', quantity: 3 }));
check('a different body is a different piece of work', other !== first);

const otherPath = keyFor('POST', '/ride-bookings', body);
check('a different route is a different piece of work', otherPath !== first && otherPath !== other);

const get = keyFor('GET', '/orders', body);
check('a read has its own signature and never shares a write key', get !== first);

settle('POST', '/orders', body);
const afterSettle = keyFor('POST', '/orders', body);
check('after it lands, the same request is new work with a new key', afterSettle !== first, `${afterSettle} vs ${first}`);
check('the new key is still stable for its own retries', keyFor('POST', '/orders', body) === afterSettle);

/* Time passing must not resurrect a key that was already used. */
forgetAll();
const before = keyFor('PUT', '/me/profile', '{"fullName":"منة"}');
settle('PUT', '/me/profile', '{"fullName":"منة"}');
const later = keyFor('PUT', '/me/profile', '{"fullName":"منة"}');
check('the same edit made twice is two attempts, not one', before !== later);

const unique = new Set(Array.from({ length: 50 }, () => keyFor('POST', `/thing/${Math.random()}`, '{}')));
check('keys do not collide', unique.size === 50);

forgetAll();
check('clearing the slate forgets everything', keyFor('POST', '/orders', body) !== first);

/* "Still being processed" is a wait, not a failure. */
check(
  'the in-flight refusal is recognised as a wait',
  isStillProcessing(409, 'That request is still being processed. Try again in a moment.'),
);
check('and in Arabic too', isStillProcessing(409, 'الطلب ده قيد التنفيذ'));
check('a real conflict is not a wait', !isStillProcessing(409, 'That account already has this role.'));
check('a 422 is not a wait', !isStillProcessing(422, 'That request is still being processed.'));

console.log(`\nidempotency: ${passed} checks passed`);
