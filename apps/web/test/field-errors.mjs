/**
 * A 422 that names a field has to reach that field.
 */
import { fieldErrors, formMessage } from '../src/lib/fieldErrors.ts';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

/* The page is Arabic by default in these tests, like the app. */
globalThis.document = { documentElement: { lang: 'ar' } };

class FakeError extends Error {
  constructor(status, details) { super('Invalid request'); this.status = status; this.details = details; this.code = 'VALIDATION_ERROR'; }
}

const issues = [
  { path: ['phone'], message: 'Enter an Egyptian mobile number, for example 01012345678.' },
  { path: ['password'], message: 'Use at least 8 characters.' },
];

const make = (status, details) => new FakeError(status, details);

const error = make(422, issues);
const fields = fieldErrors(error);
check('the mobile gets its own message, in Arabic', fields.phone === 'اكتب رقم موبايل مصري، مثال 01012345678.', fields.phone);
check('the password gets its own message', fields.password === 'كلمة السر ٨ حروف على الأقل.', fields.password);
check('a field with nothing wrong says nothing', fields.email === undefined);

const firstOnly = fieldErrors(make(422, [
  { path: ['phone'], message: 'Enter an Egyptian mobile number, for example 01012345678.' },
  { path: ['phone'], message: 'Use at least 8 characters.' },
]));
check('one message per field, the first one', Object.keys(firstOnly).length === 1 && firstOnly.phone.startsWith('اكتب رقم موبايل'));

const nested = fieldErrors(make(422, [{ path: ['business', 'name'], message: 'Required' }]));
check('a nested path lands on its top-level field', nested.business === 'القيمة دي مش مظبوطة، راجعها.', nested.business);

check('a non-422 is not a field problem', Object.keys(fieldErrors(make(409, issues))).length === 0);
check('no details means no field messages', Object.keys(fieldErrors(make(422, undefined))).length === 0);
check('a plain error is not a field problem', Object.keys(fieldErrors(new Error('boom'))).length === 0);
check('the top line stays quiet when the fields speak', formMessage(error, 'fallback') === '');

globalThis.document = { documentElement: { lang: 'en' } };
const english = fieldErrors(make(422, issues));
check('the English page keeps the English words', english.phone === 'Enter an Egyptian mobile number, for example 01012345678.', english.phone);

console.log(`\nfield errors: ${passed} checks passed`);
