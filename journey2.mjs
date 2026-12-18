import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
const prisma = new PrismaClient();
const API = 'https://sahl-api-v2.vercel.app/api/v1';
const jars = {};
async function req(who, method, path, body, raw) {
  const headers = { ...(jars[who] ? { cookie: jars[who] } : {}) };
  let payload;
  if (raw) { headers['content-type'] = 'image/jpeg'; payload = raw; }
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + path, { method, headers, body: payload });
  const sc = res.headers.getSetCookie?.() ?? [];
  if (sc.length) jars[who] = sc.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { status: res.status, json };
}
const brief = (r) => `${r.status} ${JSON.stringify(r.json).slice(0, 300)}`;

// 1. sign the two new accounts in
console.log('OWNER LOGIN', brief(await req('owner', 'POST', '/auth/login', { email: 'abdoalkest1+owner2@gmail.com', password: 'SahlOwner2026!' })));
console.log('STUDENT LOGIN', brief(await req('student', 'POST', '/auth/login', { email: 'abdoalkest1+student2@gmail.com', password: 'SahlStudent2026!' })));
console.log('ADMIN LOGIN', brief(await req('admin', 'POST', '/auth/login', { email: 'admin@sahl.eg', password: 'SahlAdmin2026!' })));

// 2. confirm both emails
console.log('OWNER EMAIL', brief(await req('owner', 'POST', '/auth/verification/confirm', { purpose: 'EMAIL_VERIFICATION', code: '151914' })));
console.log('STUDENT EMAIL', brief(await req('student', 'POST', '/auth/verification/confirm', { purpose: 'EMAIL_VERIFICATION', code: '612682' })));

// 3. admin confirms both mobiles by hand
const phones = await req('admin', 'GET', '/admin/phones');
const pending = (phones.json?.data?.users ?? []).filter((u) => ['abdoalkest1+owner2@gmail.com', 'abdoalkest1+student2@gmail.com'].includes(u.email));
for (const user of pending) {
  console.log('VERIFY PHONE', user.email, brief(await req('admin', 'POST', `/admin/phones/${user.id}/verify`, {})));
}

// 4. the owner sends a verification request with two documents
const opened = await req('owner', 'POST', '/verification/requests', {});
const requestId = opened.json?.data?.request?.id;
console.log('OPEN REQUEST', brief(opened));
const jpeg = readFileSync('apps/web/public/img/home/arch-calm.jpg');
for (const type of ['NATIONAL_ID_FRONT', 'PROPERTY_DEED']) {
  console.log('UPLOAD', type, brief(await req('owner', 'PUT', `/verification/requests/${requestId}/documents/${type}`, undefined, jpeg)));
}
console.log('SUBMIT', brief(await req('owner', 'POST', `/verification/requests/${requestId}/submit`, {})));

// 5. the admin reads the queue and approves it
const queue = await req('admin', 'GET', '/admin/verifications?status=PENDING_REVIEW');
const row = (queue.json?.data?.queue ?? []).find((r) => r.id === requestId);
console.log('IN QUEUE', row ? `${row.applicant.fullName} · ${row.role} · ${row.documents.length} docs` : 'NOT FOUND');
console.log('APPROVE', brief(await req('admin', 'POST', `/admin/verifications/${requestId}/decision`, { decision: 'APPROVE', reason: 'المستندات واضحة ومطابقة.' })));

// 6. the admin's numbers after the decision
const overview = await req('admin', 'GET', '/admin/overview');
const totals = overview.json?.data?.totals ?? {};
console.log('OVERVIEW', JSON.stringify({ accounts: totals.accounts, owners: totals.owners, queue: overview.json?.data?.queue?.length, openComplaints: totals.openComplaints, restaurants: totals.restaurants, offers: totals.offers }));

// 7. the student books a table, cancels it, and complains about it
const restaurant = await prisma.restaurant.findFirst({
  where: { isActive: true, verificationStatus: 'VERIFIED', tables: { some: { isActive: true } } },
  select: { id: true, name: true, area: true },
});
console.log('RESTAURANT', JSON.stringify(restaurant));
const startsAt = new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString();
const booking = await req('student', 'POST', '/me/reservations', { restaurantId: restaurant.id, startsAt, partySize: 2, contactPhone: '+201000000132' });
console.log('RESERVE', brief(booking));
const reservationId = booking.json?.data?.reservation?.id;
const reference = booking.json?.data?.reservation?.reference;
console.log('CANCEL', brief(await req('student', 'POST', `/me/reservations/${reservationId}/cancel`, {})));
const complaint = await req('student', 'POST', '/me/complaints', {
  targetType: 'RESTAURANT',
  targetId: reference,
  category: 'RESERVATION',
  description: `حجزت ترابيزة لاتنين في «${restaurant.name}» ورقم الحجز ${reference}، وبعد ما لغيت الحجز محتاج أتأكد إن مفيش أي مبلغ هيتحسب عليّا.`,
});
console.log('COMPLAINT', brief(complaint));
const complaintId = complaint.json?.data?.complaint?.id;

// 8. the admin answers it
const list = await req('admin', 'GET', '/admin/complaints?status=OPEN');
const mine = (list.json?.data?.complaints ?? []).find((c) => c.id === complaintId);
console.log('ADMIN SEES', mine ? `${mine.reference} · ${mine.reporter.fullName} · ${mine.category}` : 'NOT FOUND');
console.log('DECIDE', brief(await req('admin', 'POST', `/admin/complaints/${complaintId}/decision`, { decision: 'RESOLVED', resolution: 'الحجز اتلغى قبل ميعاده ومفيش أي مبلغ محسوب. اتأكدنا من السجل.' })));

// 9. the student sees the answer and the notification
console.log('STUDENT SEES', brief(await req('student', 'GET', '/me/complaints')));
const notes = await req('student', 'GET', '/me/notifications');
console.log('NOTIFICATION', JSON.stringify((notes.json?.data?.notifications ?? []).filter((n) => n.type === 'COMPLAINT').slice(0, 1)));

await prisma.$disconnect();
