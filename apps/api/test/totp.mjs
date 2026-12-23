/**
 * The two things a second factor stands on: the published test vectors, so the
 * codes match every authenticator app, and an envelope that cannot be read
 * without the key.
 */
import { codeAt, verifyTotp, base32Decode, base32Encode, newTotpSecret, otpauthUrl } from '../src/lib/totp.ts';
import { seal, open } from '../src/lib/seal.ts';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 160)}`); process.exitCode = 1; }
};

/* RFC 6238, appendix B: the SHA-1 rows, secret "12345678901234567890". */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const vectors = [
  [59_000, '287082'],
  [1_111_111_109_000, '081804'],
  [1_111_111_111_000, '050471'],
  [1_234_567_890_000, '005924'],
  [2_000_000_000_000, '279037'],
];
for (const [at, expected] of vectors) {
  check(`RFC 6238 vector at ${at}`, codeAt(RFC_SECRET, at) === expected, codeAt(RFC_SECRET, at));
}

const secret = newTotpSecret();
check('a secret is twenty bytes of base32', base32Decode(secret).length === 20 && /^[A-Z2-7]+$/.test(secret));

const now = 1_700_000_000_000;
const live = codeAt(secret, now);
check('the live code verifies', verifyTotp(secret, live, now).ok);
check('one step back still verifies', verifyTotp(secret, codeAt(secret, now - 30_000), now).ok);
check('one step forward still verifies', verifyTotp(secret, codeAt(secret, now + 30_000), now).ok);
check('two steps back is refused', !verifyTotp(secret, codeAt(secret, now - 90_000), now).ok);
check('a wrong code is refused', !verifyTotp(secret, '000000', now).ok);
check('nonsense is refused', !verifyTotp(secret, 'abcdef', now).ok);
check('the step is reported so a code cannot be replayed', verifyTotp(secret, live, now).step === Math.floor(now / 30_000));
check('the QR carries the issuer and the secret', otpauthUrl(secret, 'desk@example.invalid').includes(`secret=${secret}`) && otpauthUrl(secret, 'x').includes('issuer=SAHL'));

/* The envelope around the secret. */
process.env.MFA_ENCRYPTION_KEY = 'test-key-for-the-envelope-000000';
const sealed = seal('JBSWY3DPEHPK3PXP');
check('a sealed secret does not contain the secret', !sealed.includes('JBSWY3DPEHPK3PXP'));
check('and opens again', open(sealed) === 'JBSWY3DPEHPK3PXP', open(sealed));
check('a tampered envelope is refused', (() => {
  const parts = sealed.split('.');
  const flipped = parts.map((part, index) => (index === 1 ? part.slice(0, -2) + (part.slice(-2) === 'AA' ? 'BB' : 'AA') : part)).join('.');
  try { open(flipped); return false; } catch { return true; }
})());

console.log(`\ntotp: ${passed} checks passed`);
