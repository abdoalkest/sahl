import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar-EG' });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
await p.getByLabel(/البريد|Email/i).fill('student.dash@example.test');
await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill('Tanta2026student');
await p.getByRole('button', { name: /دخول|Sign in/i }).click();
await p.waitForURL(/dashboard/, { timeout: 20000 });
const out = await p.evaluate(async () => {
  const call = async (path, body) => {
    const r = await fetch('/api/v1' + path, {
      method: body ? 'POST' : 'GET', credentials: 'include',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const res = {};
  res.me = (await call('/me/profile')).body?.data?.profile;
  const trips = (await call('/public/catalog/transport?locale=ar')).body?.data?.items ?? [];
  res.trips = trips.length;
  if (trips[0]) {
    res.rideCreate = await call('/me/ride-bookings', { tripId: trips[0].id, seats: 2, note: 'اختبار من الفحص' });
    res.rideDuplicate = await call('/me/ride-bookings', { tripId: trips[0].id, seats: 1 });
    const bid = res.rideCreate.body?.data?.booking?.id;
    if (bid) res.rideCancel = await call(`/me/ride-bookings/${bid}/cancel`, {});
  }
  const props = (await call('/public/catalog/housing?locale=ar')).body?.data?.items ?? [];
  res.props = props.length;
  if (props[0]) res.housingCreate = await call('/me/housing-requests', { propertyId: props[0].id, message: 'مهتم بالشقة', contactPhone: '01123456789' });
  const offers = (await call('/public/catalog/offers?locale=ar&kind=FOOD')).body?.data?.items ?? [];
  res.offers = offers.length;
  if (offers[0]) {
    res.orderCreate = await call('/me/orders', { offerId: offers[0].id, quantity: 2, fulfillmentType: 'PICKUP', note: 'من غير شطة' });
    res.orderDeliveryNoAddr = await call('/me/orders', { offerId: offers[0].id, quantity: 1, fulfillmentType: 'DELIVERY' });
    const oid = res.orderCreate.body?.data?.order?.id;
    if (oid) res.orderCancel = await call(`/me/orders/${oid}/cancel`, {});
  }
  res.activity = (await call('/me/activity')).body?.data;
  res.notifications = (await call('/me/notifications')).body?.data?.unread;
  return res;
});
console.log(JSON.stringify(out, null, 1));
console.log('pageerrors', errs);
await b.close();
