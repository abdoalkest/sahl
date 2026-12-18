import { readFileSync } from 'node:fs';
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
  let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}
const brief = (r) => `${r.status} ${JSON.stringify(r.json).slice(0, 240)}`;

console.log('LOGIN', brief(await req('owner','POST','/auth/login',{email:'abdoalkest1+owner2@gmail.com',password:'SahlOwner2026!'})).slice(0,40),
  brief(await req('student','POST','/auth/login',{email:'abdoalkest1+student2@gmail.com',password:'SahlStudent2026!'})).slice(0,40),
  brief(await req('admin','POST','/auth/login',{email:'admin@sahl.eg',password:'SahlAdmin2026!'})).slice(0,40));

const mine = await req('owner','GET','/verification/mine');
const requestId = mine.json?.data?.request?.id;
console.log('REQUEST', requestId, mine.json?.data?.request?.status);
const jpeg = readFileSync('apps/web/public/img/home/arch-calm.jpg');
for (const type of ['NATIONAL_ID_FRONT','PROPERTY_DEED']) {
  console.log('UPLOAD', type, brief(await req('owner','PUT',`/verification/requests/${requestId}/documents/${type}`, undefined, jpeg)));
}
console.log('SUBMIT', brief(await req('owner','POST',`/verification/requests/${requestId}/submit`,{})));

const queue = await req('admin','GET','/admin/verifications?status=PENDING_REVIEW');
const row = (queue.json?.data?.queue ?? []).find((r) => r.id === requestId);
console.log('QUEUE', row ? `${row.applicant.fullName} · ${row.role} · ${row.documents.map(d=>d.type).join('+')}` : 'NOT FOUND');
console.log('APPROVE', brief(await req('admin','POST',`/admin/verifications/${requestId}/decision`,{decision:'APPROVE',reason:'المستندات واضحة ومطابقة للبيانات.'})));

const overview = await req('admin','GET','/admin/overview');
const t = overview.json?.data?.totals ?? {};
console.log('OVERVIEW', JSON.stringify({accounts:t.accounts,owners:t.owners,queue:overview.json?.data?.queue?.length,openComplaints:t.openComplaints,offers:t.offers,properties:t.properties}));

const complaint = await req('student','POST','/me/complaints',{
  targetType:'RESTAURANT', targetId:'SAHL-T-79DA3F', category:'RESERVATION',
  description:'حجزت ترابيزة لاتنين في «كشري النيل» ورقم الحجز SAHL-T-79DA3F، ولغيت الحجز قبل ميعاده. محتاج أتأكد إن مفيش أي مبلغ هيتحسب عليّا.',
});
console.log('COMPLAINT', brief(complaint));
const complaintId = complaint.json?.data?.complaint?.id;

const list = await req('admin','GET','/admin/complaints?status=OPEN');
const found = (list.json?.data?.complaints ?? []).find((c) => c.id === complaintId);
console.log('ADMIN SEES', found ? `${found.reference} · ${found.reporter.fullName} · ${found.category} · ${found.status}` : 'NOT FOUND');
console.log('DECIDE', brief(await req('admin','POST',`/admin/complaints/${complaintId}/decision`,{decision:'RESOLVED',resolution:'الحجز اتلغى قبل ميعاده ومفيش أي مبلغ محسوب عليك. راجعنا سجل الحجز وردينا عليه.'})));

const after = await req('student','GET','/me/complaints');
console.log('STUDENT SEES', JSON.stringify((after.json?.data?.complaints ?? []).map((c) => ({ref:c.reference,status:c.status,resolution:c.resolution}))));
const notes = await req('student','GET','/me/notifications');
console.log('NOTIFICATION', JSON.stringify((notes.json?.data?.notifications ?? []).filter((n) => n.type === 'COMPLAINT').map((n) => ({title:n.titleAr,body:n.bodyAr}))));
