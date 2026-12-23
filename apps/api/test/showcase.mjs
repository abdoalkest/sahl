/**
 * The demo world the seeder can build has to be exactly what it promises: the
 * counts the pages read, and the one decision the desk queue shows. This runs
 * the seeder with --showcase against the test database, checks the rows, and
 * takes them out again, so a later test file never sees them.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${extra}`); process.exitCode = 1; }
};

const where = { id: { startsWith: 'fxw' } };
const wipe = async () => {
  await prisma.review.deleteMany({ where });
  await prisma.payment.deleteMany({ where });
  await prisma.orderItem.deleteMany({ where });
  await prisma.order.deleteMany({ where });
  await prisma.rideBooking.deleteMany({ where });
  await prisma.rideTrip.deleteMany({ where });
  await prisma.vehicle.deleteMany({ where });
  await prisma.housingMessage.deleteMany({ where });
  await prisma.housingThread.deleteMany({ where });
  await prisma.housingRequest.deleteMany({ where });
  await prisma.propertyImage.deleteMany({ where });
  await prisma.property.deleteMany({ where });
  await prisma.studySpotImage.deleteMany({ where });
  await prisma.studySpot.deleteMany({ where });
  await prisma.offer.deleteMany({ where });
  await prisma.restaurant.deleteMany({ where });
  await prisma.verificationRequest.deleteMany({ where });
  await prisma.studentOptionRequest.deleteMany({ where });
};

try {
  await wipe();
  const run = () => execFileSync(process.execPath, [new URL('../prisma/seed-fixtures.mjs', import.meta.url).pathname, '--showcase'], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
  const first = run();
  check('the seeder reports the world it built', /showcase: 2 shops, 6 offers, 2 flats, 3 rides, 1 study spot, 1 order, 2 reviews/.test(first), first.trim());

  const live = await prisma.offer.count({ where: { ...where, status: 'APPROVED', startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } });
  check('five approved offers are live', live === 5, String(live));
  const soldOut = await prisma.offer.count({ where: { ...where, quantityAvailable: 0 } });
  check('one offer has run out', soldOut === 1, String(soldOut));
  const flats = await prisma.property.count({ where: { ...where, status: 'AVAILABLE', images: { some: {} } } });
  check('two flats are published with photos', flats === 2, String(flats));
  const rides = await prisma.rideTrip.count({ where: { ...where, status: 'PUBLISHED', departAt: { gt: new Date() } } });
  check('two rides are still ahead', rides === 2, String(rides));
  const reviewed = await prisma.review.count({ where: { ...where, status: 'PUBLISHED' } });
  check('two reviews are published', reviewed === 2, String(reviewed));
  const pendingOffer = await prisma.offer.count({ where: { ...where, status: 'PENDING_APPROVAL' } });
  check('one offer waits for the desk', pendingOffer === 1, String(pendingOffer));
  const pendingOption = await prisma.studentOptionRequest.count({ where: { ...where, status: 'SUBMITTED' } });
  check('one student request waits for the desk', pendingOption === 1, String(pendingOption));
  const pendingVerification = await prisma.verificationRequest.count({ where: { ...where, status: 'PENDING_REVIEW' } });
  check('one verification waits for the desk', pendingVerification === 1, String(pendingVerification));

  const second = run();
  const again = await prisma.offer.count({ where });
  check('running it twice changes nothing', /showcase: 2 shops, 6 offers/.test(second) && again === 6, `${again} offers`);
} catch (error) {
  check('the seeder runs', false, String(error).split('\n')[0]);
} finally {
  await wipe();
  await prisma.$disconnect();
}

console.log(`\nshowcase: ${passed} checks passed; the demo rows are removed.`);
