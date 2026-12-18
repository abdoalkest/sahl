import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function login(email, pass) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar-EG' });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
  await p.getByLabel(/البريد|Email/i).fill(email);
  await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(pass);
  await p.getByRole('button', { name: /دخول|Sign in/i }).click();
  await p.waitForURL(/dashboard/, { timeout: 20000 });
  return { ctx, p };
}
const student = await login('student.dash@example.test', 'Tanta2026student');
const created = await student.p.evaluate(async () => {
  const call = async (path, body) => {
    const r = await fetch('/api/v1' + path, { method: body ? 'POST' : 'GET', credentials: 'include', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const offers = (await call('/public/catalog/offers?locale=ar&kind=FOOD')).body?.data?.items ?? [];
  const order = await call('/me/orders', { offerId: offers[0].id, quantity: 1, fulfillmentType: 'PICKUP' });
  const activity = await call('/me/activity');
  return { order: order.body?.data?.order, payment: activity.body?.data?.orders?.[0]?.payment };
});
await student.ctx.close();
const owner = await login('koshary.dash@example.test', 'Tanta2026student');
const advanced = await owner.p.evaluate(async (orderId) => {
  const call = async (path, body) => {
    const r = await fetch('/api/v1' + path, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const steps = [];
  for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
    steps.push({ status, ...(await call(`/provider/orders/${orderId}/status`, { status })) });
  }
  return steps;
}, created.order.id);
const after = await owner.p.evaluate(async () => {
  const r = await fetch('/api/v1/provider/dashboard/restaurant', { credentials: 'include' });
  const d = (await r.json()).data;
  return d.orders.find((o) => o.status === 'COMPLETED')?.reference ?? null;
});
await owner.ctx.close();
const check = await login('student.dash@example.test', 'Tanta2026student');
const pay = await check.p.evaluate(async () => {
  const r = await fetch('/api/v1/me/activity', { credentials: 'include' });
  const d = (await r.json()).data;
  return d.orders.slice(0, 2).map((o) => ({ ref: o.reference, status: o.status, payment: o.payment }));
});
await check.ctx.close();
console.log(JSON.stringify({ created, advanced: advanced.map((s) => [s.status, s.status === 200 ? 'ok' : s.body?.error?.message]), completedRef: after, pay, errors: errs }, null, 1));
await b.close();
