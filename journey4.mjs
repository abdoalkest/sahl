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
const brief = (r) => `${r.status} ${JSON.stringify(r.json).slice(0, 220)}`;

await req('owner','POST','/auth/login',{email:'abdoalkest1+owner2@gmail.com',password:'SahlOwner2026!'});
await req('admin','POST','/auth/login',{email:'admin@sahl.eg',password:'SahlAdmin2026!'});
const mine = await req('owner','GET','/verification/mine');
const requestId = mine.json?.data?.request?.id;
const jpeg = readFileSync('apps/web/public/img/home/arch-calm.jpg');
for (const type of ['NATIONAL_ID_FRONT','PROPERTY_DEED']) {
  console.log('UPLOAD', type, brief(await req('owner','PUT',`/verification/requests/${requestId}/documents/${type}`, undefined, jpeg)));
}
console.log('SUBMIT', brief(await req('owner','POST',`/verification/requests/${requestId}/submit`,{})));
const queue = await req('admin','GET','/admin/verifications?status=PENDING_REVIEW');
const row = (queue.json?.data?.queue ?? []).find((r) => r.id === requestId);
console.log('QUEUE', row ? `${row.applicant.fullName} · ${row.role} · ${row.documents.map(d=>d.type).join(' + ')}` : 'NOT FOUND');
const docId = (mine.json?.data?.request?.documents ?? [])[0]?.id;
console.log('APPROVE', brief(await req('admin','POST',`/admin/verifications/${requestId}/decision`,{decision:'APPROVE',reason:'المستندات واضحة ومطابقة للبيانات.'})));
const doc = await req('admin','GET',`/verification/documents/${row?.documents?.[0]?.id ?? docId}`);
console.log('DOC READ BACK', doc.status, doc.json?.raw ? 'bytes ' + String(doc.json.raw).length : 'ok');
