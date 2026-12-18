import assert from 'node:assert/strict';

const BASE = process.env.API_BASE ?? 'http://127.0.0.1:4000/api/v1';
const stamp = Date.now().toString().slice(-7);
const log = [];

function client() {
  let cookie = '';
  async function call(method, path, { body, raw, contentType, expect = 200, as = 'json' } = {}) {
    const headers = { Origin: 'http://localhost:5173' };
    if (cookie) headers.Cookie = cookie;
    if (contentType) headers['Content-Type'] = contentType;
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    for (const entry of setCookie) {
      const pair = entry.split(';')[0];
      if (pair.startsWith('sahl_session=')) cookie = pair;
    }
    const text = await res.text();
    if (as === 'raw') {
      if (expect !== null) assert.equal(res.status, expect, `${method} ${path} → ${res.status}`);
      return { status: res.status, body: text };
    }
    const payload = text ? JSON.parse(text) : null;
    if (expect !== null) {
      assert.equal(res.status, expect, `${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
    }
    return { status: res.status, body: payload };
  }
  return { call };
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

let phoneSeq = 0;
async function register(role, extra) {
  const c = client();
  phoneSeq += 1;
  const email = `${role.toLowerCase()}.${stamp}.${phoneSeq}@example.test`;
  await c.call('POST', '/auth/register', {
    expect: 201,
    body: {
      role,
      fullName: `اختبار ${role}`,
      email,
      phone: `0109${String((Number(stamp) + phoneSeq * 7919) % 10000000).padStart(7, '0')}`,
      password: 'SahlTest2026pass',
      locale: 'AR',
      ...extra,
    },
  });
  return { c, email };
}

// ---------------------------------------------------------------- property owner
const owner = await register('PROPERTY_OWNER', { city: 'Tanta' });
const draft = await owner.c.call('POST', '/provider/properties', {
  expect: 201,
  body: {
    title: 'شقة بغرفتين قريبة من الجامعة',
    description: 'شقة مفروشة بغرفتين وصالة، على بعد خمس دقائق من بوابة الجامعة، تشمل الماء والكهرباء.',
    propertyType: 'FULL_APARTMENT',
    addressLine: '12 شارع الجيش، طنطا',
    area: 'El Geish',
    monthlyRent: '4000.00',
    rooms: 2,
    furnishing: 'FURNISHED',
  },
});
const propertyId = draft.body.data.property.id;
assert.equal(draft.body.data.property.status, 'DRAFT');

const before = await owner.c.call('POST', `/provider/properties/${propertyId}/publish`, { expect: 403 });
assert.equal(before.body.error.code, 'VERIFICATION_REQUIRED');
assert.equal(before.body.error.details.status, 'NOT_SUBMITTED');
log.push(['publish blocked before any request', before.body.error.details.status]);

const opened = await owner.c.call('POST', '/verification/requests', { expect: 201 });
const ownerRequest = opened.body.data.request.id;
assert.deepEqual(opened.body.data.request.required, ['NATIONAL_ID_FRONT', 'PROPERTY_DEED']);

// Submitting with nothing attached is refused and names what is missing.
const empty = await owner.c.call('POST', `/verification/requests/${ownerRequest}/submit`, { expect: 422 });
assert.deepEqual(empty.body.error.details.missing, ['NATIONAL_ID_FRONT', 'PROPERTY_DEED']);
log.push(['submit refused with no documents', empty.body.error.details.missing.join(',')]);

for (const type of ['NATIONAL_ID_FRONT', 'PROPERTY_DEED']) {
  const uploaded = await owner.c.call('PUT', `/verification/requests/${ownerRequest}/documents/${type}`, {
    expect: 201,
    raw: PDF,
    contentType: 'application/pdf',
  });
  assert.equal(uploaded.body.data.document.sizeBytes, PDF.length);
}
// A file that claims to be a PDF but is not, is refused.
const fake = await owner.c.call('PUT', `/verification/requests/${ownerRequest}/documents/PROPERTY_DEED`, {
  expect: 422,
  raw: Buffer.from('this is not a pdf at all'),
  contentType: 'application/pdf',
});
assert.match(fake.body.error.message, /not the type it claims/i);
// A type the role is not asked for is refused.
const wrongType = await owner.c.call('PUT', `/verification/requests/${ownerRequest}/documents/TAX_CARD`, {
  expect: 422,
  raw: PDF,
  contentType: 'application/pdf',
});
assert.equal(wrongType.body.error.details.field, 'type');
log.push(['upload rules', 'fake pdf 422, wrong type 422']);

const submitted = await owner.c.call('POST', `/verification/requests/${ownerRequest}/submit`);
assert.equal(submitted.body.data.request.status, 'PENDING_REVIEW');

const pending = await owner.c.call('POST', `/provider/properties/${propertyId}/publish`, { expect: 403 });
assert.equal(pending.body.error.details.status, 'PENDING_REVIEW');
log.push(['publish blocked while pending', 'PENDING_REVIEW']);

// ---------------------------------------------------------------------- admin
const admin = client();
await admin.call('POST', '/auth/login', {
  body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
});
const queue = await admin.call('GET', '/admin/verifications?status=PENDING_REVIEW');
const mine = queue.body.data.queue.find((row) => row.id === ownerRequest);
assert.ok(mine, 'the request is in the admin queue');
assert.equal(mine.waitingOn, 'ADMIN');
log.push(['admin queue', `${queue.body.data.queue.length} waiting`]);

// A non-admin cannot reach the queue.
await owner.c.call('GET', '/admin/verifications', { expect: 403 });

// A decision needs a reason unless it approves.
await admin.call('POST', `/admin/verifications/${ownerRequest}/decision`, { expect: 422, body: { decision: 'REJECT' } });
const more = await admin.call('POST', `/admin/verifications/${ownerRequest}/decision`, {
  body: { decision: 'REQUEST_DOCUMENTS', reason: 'صورة البطاقة غير واضحة، أعد تصويرها.' },
});
assert.equal(more.body.data.request.status, 'ADDITIONAL_DOCUMENTS_REQUIRED');

const afterAsk = await owner.c.call('GET', '/verification/mine');
assert.equal(afterAsk.body.data.request.decisionReason, 'صورة البطاقة غير واضحة، أعد تصويرها.');
log.push(['ask for another document', afterAsk.body.data.request.status]);

await owner.c.call('PUT', `/verification/requests/${ownerRequest}/documents/NATIONAL_ID_FRONT`, {
  expect: 201,
  raw: PDF,
  contentType: 'application/pdf',
});
await owner.c.call('POST', `/verification/requests/${ownerRequest}/submit`);
const approved = await admin.call('POST', `/admin/verifications/${ownerRequest}/decision`, { body: { decision: 'APPROVE' } });
assert.equal(approved.body.data.request.status, 'VERIFIED');

const published = await owner.c.call('POST', `/provider/properties/${propertyId}/publish`);
assert.equal(published.body.data.property.status, 'AVAILABLE');
assert.ok(published.body.data.property.publishedAt);
log.push(['publish after approval', published.body.data.property.status]);

// ---------------------------------------------------------------------- driver
const driver = await register('DRIVER', { city: 'Tanta' });
const driverRequest = (await driver.c.call('POST', '/verification/requests', { expect: 201 })).body.data.request.id;
for (const type of ['NATIONAL_ID_FRONT', 'DRIVING_LICENSE', 'VEHICLE_REGISTRATION']) {
  await driver.c.call('PUT', `/verification/requests/${driverRequest}/documents/${type}`, {
    expect: 201,
    raw: PDF,
    contentType: 'application/pdf',
  });
}
await driver.c.call('POST', `/verification/requests/${driverRequest}/submit`);
const rejected = await admin.call('POST', `/admin/verifications/${driverRequest}/decision`, {
  body: { decision: 'REJECT', reason: 'رخصة القيادة منتهية.' },
});
assert.equal(rejected.body.data.request.status, 'REJECTED');
const driverView = await driver.c.call('GET', '/verification/mine');
assert.equal(driverView.body.data.request.status, 'REJECTED');
assert.equal(driverView.body.data.request.decisionReason, 'رخصة القيادة منتهية.');
// A rejected request cannot be resubmitted as it stands.
await driver.c.call('POST', `/verification/requests/${driverRequest}/submit`, { expect: 409 });
log.push(['driver rejected and cannot resubmit', 'REJECTED']);

// ------------------------------------------------------------ restaurant owner
const restaurant = await register('RESTAURANT_OWNER', {
  businessName: `كشري اختبار ${stamp.slice(-3)}`,
  businessType: 'RESTAURANT',
  area: 'El Geish',
  addressLine: '12 El Geish Street, Tanta',
  businessPhone: '0403334444',
  description: 'Koshary and sandwiches',
});
const restRequest = (await restaurant.c.call('POST', '/verification/requests', { expect: 201 })).body.data.request.id;
for (const type of ['COMMERCIAL_REGISTER', 'TAX_CARD']) {
  await restaurant.c.call('PUT', `/verification/requests/${restRequest}/documents/${type}`, {
    expect: 201,
    raw: PDF,
    contentType: 'application/pdf',
  });
}
await restaurant.c.call('POST', `/verification/requests/${restRequest}/submit`);
const restApproved = await admin.call('POST', `/admin/verifications/${restRequest}/decision`, { body: { decision: 'APPROVE' } });
assert.equal(restApproved.body.data.request.status, 'VERIFIED');
log.push(['restaurant verified', 'VERIFIED']);

// ------------------------------------------------------------- document access
const ownerDocs = await owner.c.call('GET', '/verification/mine');
const firstDoc = ownerDocs.body.data.request.documents[0];
const asOwner = await owner.c.call('GET', `/verification/documents/${firstDoc.id}`, { expect: 200, as: 'raw' });
const asAdmin = await admin.call('GET', `/verification/documents/${firstDoc.id}`, { expect: 200, as: 'raw' });
const asStranger = await driver.c.call('GET', `/verification/documents/${firstDoc.id}`, { expect: 403 });
assert.equal(asStranger.body.error.code, 'FORBIDDEN');
log.push(['document access', 'owner ok, admin ok, other user 403']);

console.log(JSON.stringify({ ok: true, log }, null, 2));
