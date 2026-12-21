/**
 * A complaint can be spoken, and the recording stays private.
 *
 * The owner's rule is that a voice complaint is bounded in size and duration, its
 * type is checked, and its storage is private. The desk listens and writes what
 * it says, because this build has no speech-to-text that costs nothing.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
const headers = (token, extra = {}) => ({
  cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN,
  'x-forwarded-for': '198.51.100.71', 'x-csrf-token': 'test-csrf', ...extra,
});
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method, headers: headers(token, { 'content-type': 'application/json' }),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], complaints: [] };

try {
  const student = (await prisma.user.create({
    data: { email: `cv-st-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'طالب شكوى', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const other = (await prisma.user.create({
    data: { email: `cv-ot-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'حد تاني', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const admin = (await prisma.user.create({
    data: { email: `cv-ad-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'دعم', role: 'ADMIN', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(student, other, admin);

  const token = await sessionFor(student);
  const otherToken = await sessionFor(other);
  const adminToken = await sessionFor(admin);

  const created = await call(token, '/me/complaints', 'POST', { targetType: 'OTHER', category: 'ACCOUNT', description: 'شكوى بصوت عن الحساب' });
  check('the complaint is created', created.status === 201, JSON.stringify(created.body).slice(0, 160));
  const complaintId = created.body?.data?.complaint?.id;
  made.complaints.push(complaintId);

  /* A real WebM header with a Segment > Info carrying a 12-second duration: the
     API reads the length from the file, so the test has to send a file it can
     read rather than a few made-up bytes. */
  const webmWith = (seconds) => {
    const duration = Buffer.alloc(8);
    duration.writeDoubleBE(seconds, 0);
    const scale = Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]); // TimecodeScale = 1_000_000
    const dur = Buffer.concat([Buffer.from([0x44, 0x89, 0x88]), duration]);
    const infoBody = Buffer.concat([scale, dur]);
    const info = Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | infoBody.length]), infoBody]);
    const segment = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67, 0x80 | info.length]), info]);
    const header = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
    return Buffer.concat([header, segment]);
  };
  const audio = webmWith(12);
  const upload = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, {
    method: 'POST', headers: headers(token, { 'content-type': 'audio/webm', 'x-audio-seconds': '12' }), body: audio,
  });
  check('a voice note is accepted', upload.status === 201, String(upload.status));

  const notAudio = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, {
    method: 'POST', headers: headers(token, { 'content-type': 'audio/webm' }), body: Buffer.from('%PDF-1.7 not audio at all'),
  });
  check('a file that only claims to be audio is refused', notAudio.status === 422, String(notAudio.status));

  const noLength = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, {
    method: 'POST', headers: headers(token, { 'content-type': 'audio/mpeg' }), body: Buffer.from('ID3 not measurable'),
  });
  check('a recording whose length nobody can tell is refused', noLength.status === 422, String(noLength.status));

  const stored = await prisma.complaint.findUnique({ where: { id: complaintId }, select: { audioMime: true, audioSeconds: true, audioBytes: true } });
  check('it is stored with its type and length', stored?.audioMime === 'audio/webm' && stored?.audioSeconds === 12, JSON.stringify({ mime: stored?.audioMime, seconds: stored?.audioSeconds }));

  const wrongType = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, {
    method: 'POST', headers: headers(token, { 'content-type': 'application/pdf' }), body: audio,
  });
  check('a file that is not audio is refused', wrongType.status === 422, String(wrongType.status));

  const tooLong = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, {
    method: 'POST', headers: headers(token, { 'content-type': 'audio/webm' }), body: webmWith(600),
  });
  check('a recording over two minutes is refused', tooLong.status === 422, String(tooLong.status));

  const mine = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, { headers: headers(token) });
  check('the reporter can play it back', mine.status === 200 && (await mine.arrayBuffer()).byteLength > 0, String(mine.status));
  check('and it is marked private', (mine.headers.get('cache-control') ?? '').includes('no-store'), mine.headers.get('cache-control') ?? '');

  const stranger = await fetch(`${BASE}/me/complaints/${complaintId}/audio`, { headers: headers(otherToken) });
  check('nobody else can play it', stranger.status === 404, String(stranger.status));

  const desk = await fetch(`${BASE}/admin/complaints/${complaintId}/audio`, { headers: headers(adminToken) });
  check('the desk can', desk.status === 200, String(desk.status));

  const transcript = await call(adminToken, `/admin/complaints/${complaintId}/transcript`, 'POST', { transcript: 'بيقول إن الأوردر وصل بارد.' });
  check('the desk writes what it says', transcript.status === 200, JSON.stringify(transcript.body).slice(0, 160));
  const after = await prisma.complaint.findUnique({ where: { id: complaintId }, select: { audioTranscript: true } });
  check('and the words are kept with the complaint', after?.audioTranscript?.includes('بارد') === true, String(after?.audioTranscript));
} finally {
  await prisma.complaint.deleteMany({ where: { id: { in: made.complaints.filter(Boolean) } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\ncomplaint voice: ${passed} checks passed; the test rows are removed.`);
}
