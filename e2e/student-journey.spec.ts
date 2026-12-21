import { test, expect, type Page } from '@playwright/test';

/**
 * The journey a student actually takes, in a browser:
 *
 *   register → confirm the email with the code → browse the catalog →
 *   book a seat on a ride → find that booking on the student dashboard.
 *
 * It runs against the real API and the real database, so every step is the
 * production code path. The only help it gets is the local development code
 * note: no mail provider is connected in a test run, so the app prints the
 * code on the page and the test reads it there, the same way a person would.
 */

const stamp = Date.now();
const email = `journey-${stamp}@example.invalid`;
const phone = `011${String(stamp).slice(-8)}`;
const password = 'Sahl2026pass';

/** The Arabic label or the English one: the suite runs in Arabic, and the
 *  selectors should not break the day the default flips. */
const any = (pattern: RegExp) => pattern;

async function signUp(page: Page) {
  await page.goto('/register');
  await page.locator('input[name="role"][value="STUDENT"]').check();
  await page.locator('input[name="fullName"]').fill('طالب تجربة المتصفح');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="phone"]').fill(phone);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="faculty"]').fill('حاسبات ومعلومات');
  await page.locator('input[name="academicYear"]').fill('الثانية');
  await page.locator('input[name="studentNumber"]').fill(`2026${String(stamp).slice(-5)}`);
  await page.locator('form.auth__form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/verify/, { timeout: 30_000 });
}

/** The code the app shows instead of mailing one in a local run. */
async function readEmailCode(page: Page) {
  const note = page.locator('.auth__devnote li').filter({ hasText: 'email' }).first();
  await expect(note).toBeVisible({ timeout: 30_000 });
  const code = (await note.locator('code').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  return code;
}

test('a student signs up, confirms the email, browses, books a seat and follows it', async ({ page }) => {
  await signUp(page);

  /* ── the email code ─────────────────────────────────────────────────── */
  const code = await readEmailCode(page);
  const emailBlock = page.locator('section.auth__verify-block').first();
  await emailBlock.locator('input[name="code"]').fill(code);
  await emailBlock.locator('button[type="submit"]').click();

  /* The email is confirmed; the page says so and offers the dashboard. The
     mobile stays unconfirmed on purpose — a student can book without it. */
  await expect(page.getByText('مؤكد').first()).toBeVisible({ timeout: 30_000 });
  await page.goto('/dashboard/student');
  await expect(page).toHaveURL(/\/dashboard\/student/);

  /* ── browse ─────────────────────────────────────────────────────────── */
  await page.goto('/offers');
  await expect(page.locator('h1').first()).toBeVisible();
  const offers = page.locator('.catalog__cards a.result-card');
  await expect(offers.first()).toBeVisible({ timeout: 30_000 });
  expect(await offers.count()).toBeGreaterThan(0);

  /* ── book a seat ──────────────────────────────────────────────────────── */
  await page.goto('/transport');
  const trips = page.locator('.catalog__cards a.result-card');
  await expect(trips.first()).toBeVisible({ timeout: 30_000 });
  await trips.first().click();

  const seats = page.locator('input[name="seats"]');
  await expect(seats).toBeVisible({ timeout: 30_000 });
  await seats.fill('1');
  await page.locator('form button[type="submit"]').filter({ hasText: /مقعد|seat/i }).click();

  /* The panel answers with the booking reference: SAHL-R- and twelve hex
     characters. */
  const reference = page.getByText(/SAHL-R-[0-9A-F]{12}/i).first();
  await expect(reference).toBeVisible({ timeout: 30_000 });
  expect(await reference.innerText()).toMatch(/SAHL-R-[0-9A-F]{12}/i);

  /* ── follow the status ────────────────────────────────────────────────── */
  /* The dashboard leads with the next ride, so the booking the test just made
     has to be the thing it leads with. */
  await page.goto('/dashboard/student');
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 30_000 });
  const nextRide = page.getByRole('region', { name: /الرحلة القادمة|Your next ride/ });
  await expect(nextRide).toBeVisible({ timeout: 30_000 });
  await expect(nextRide).toContainText(/طنطا/);
  await expect(nextRide).toContainText(/مقعد/);
  await expect(nextRide).toContainText(/جنيه/);
});

/**
 * The mobile menu has to paint over the page. It used to be a child of the
 * sticky header, which has its own z-index and a backdrop-filter, so its
 * `z-index: 60` only counted inside the header and the catalogue covered it —
 * the owner's "القائمة بتفتح ورا الصفحة".
 */
test('the mobile menu is the thing you can touch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/housing');
  await page.getByRole('button', { name: /القائمة|open menu|menu/i }).first().click();
  const link = page.locator('.sahl-mobile-menu__link').first();
  await expect(link).toBeVisible();
  const onTop = await page.evaluate(() => {
    const element = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return Boolean(element?.closest('.sahl-mobile-menu'));
  });
  expect(onTop).toBe(true);
});
