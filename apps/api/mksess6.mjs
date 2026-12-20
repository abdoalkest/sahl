import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
const env = readFileSync('/workspace/sahl/apps/api/.env','utf8');
const url = /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g,'');
const p = new PrismaClient({ datasources: { db: { url } } });
const mk = async (userId) => {
  const token = randomBytes(32).toString('base64url');
  const row = await p.userSession.create({ data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now()+3600_000), ipAddress: '127.0.0.1' }, select: { id: true } });
  return { token, sessionId: row.id };
};
const out = {};
for (const [key, email] of [['owner','hala.mansour@sahl.eg'],['restaurant','ahmed.fathy@sahl.eg'],['driver','mahmoud.elsayed@sahl.eg'],['admin', process.env.ADMIN_EMAIL ?? 'admin@example.invalid']]) {
  const u = await p.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  out[key] = await mk(u.id);
}
const student = await p.user.create({ data: { email: `audit-${randomUUID()}@example.invalid`, phone: `+2010${Math.floor(Math.random()*100000000)}`, passwordHash: 'x', fullName: 'طالب فحص', role: 'STUDENT' }, select: { id: true } });
out.student = { ...(await mk(student.id)), userId: student.id };
console.log(JSON.stringify(out));
await p.$disconnect();
