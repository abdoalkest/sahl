import { Router } from 'express';
import { asyncHandler, sendData } from '../../lib/http.js';
import { getPrisma } from '../../db/prisma.js';
import { requireAuth } from '../../middleware/auth.js';

/**
 * The same reports, one role at a time.
 *
 * Every query is scoped to the account that is signed in — the student's own
 * bookings, the landlord's own flats, the driver's own trips, the shop's own
 * orders. Nothing here takes an id from the request, so a role cannot read
 * another's numbers by asking differently (owner, 22 Dec 2026).
 */

export const meReportsRouter: Router = Router();
meReportsRouter.use(requireAuth);

/* One money format on every screen: two decimals, even for zero. A bare "0"
   next to "60.00" reads like a different kind of number (review, 23 Dec 2026). */
const money = (value: unknown) => (value === null || value === undefined ? null : Number(value).toFixed(2));

meReportsRouter.get(
  '/me/reports',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw new Error('no database');
    const userId = req.auth!.userId;
    const role = req.auth!.role;

    if (role === 'STUDENT') {
      const [bookings, orders, codes, spendRides, spend] = await Promise.all([
        prisma.rideBooking.findMany({
          where: { studentId: userId },
          select: { status: true, seats: true, totalAmount: true, trip: { select: { destinationLabel: true } } },
        }),
        prisma.order.findMany({ where: { studentId: userId, preview: false }, select: { status: true, total: true, createdAt: true } }),
        prisma.cafeCode.findMany({ where: { studentId: userId }, select: { status: true, redeemedAt: true } }),
        prisma.rideBooking.aggregate({
          where: { studentId: userId, status: { in: ['ACCEPTED', 'COMPLETED'] }, preview: false, createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
          _sum: { totalAmount: true },
        }),
        /* One definition of "spent" for the whole platform, the same one the
           student dashboard uses: the last thirty days, orders that were not
           cancelled, rides that were accepted or completed, previews excluded.
           Two definitions put 2,480 and 605 on the same screen (review,
           23 Dec 2026). */
        prisma.order.aggregate({
          where: { studentId: userId, status: { not: 'CANCELLED' }, preview: false, createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
          _sum: { total: true },
        }),
      ]);
      const routes = new Map<string, number>();
      for (const booking of bookings) {
        const label = booking.trip?.destinationLabel ?? '—';
        routes.set(label, (routes.get(label) ?? 0) + 1);
      }
      sendData(res, {
        role,
        bookings: countBy(bookings.map((row) => row.status)),
        orders: countBy(orders.map((row) => row.status)),
        spent: money(Number(spendRides._sum.totalAmount ?? 0) + Number(spend._sum.total ?? 0)),
        codes: { taken: codes.length, used: codes.filter((code) => code.redeemedAt !== null).length },
        places: [...routes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, count]) => ({ label, count })),
      });
      return;
    }

    if (role === 'PROPERTY_OWNER') {
      const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId }, select: { id: true } });
      if (!profile) {
        sendData(res, { role, units: [], requests: [], averageRent: null, income: null });
        return;
      }
      const units = await prisma.property.findMany({ where: { ownerProfileId: profile.id }, select: { status: true, monthlyRent: true, area: true } });
      const requests = await prisma.housingRequest.findMany({
        where: { property: { ownerProfileId: profile.id } },
        select: { status: true, property: { select: { monthlyRent: true } } },
      });
      const accepted = requests.filter((row) => row.status === 'ACCEPTED');
      sendData(res, {
        role,
        units: countBy(units.map((unit) => unit.status)),
        requests: countBy(requests.map((row) => row.status)),
        averageRent: units.length === 0 ? null : (units.reduce((sum, unit) => sum + Number(unit.monthlyRent), 0) / units.length).toFixed(2),
        income: accepted.reduce((sum, row) => sum + Number(row.property.monthlyRent), 0).toFixed(2),
      });
      return;
    }

    if (role === 'DRIVER') {
      const profile = await prisma.driverProfile.findUnique({ where: { userId }, select: { id: true } });
      if (!profile) {
        sendData(res, { role, trips: [], bookings: [], income: null });
        return;
      }
      const trips = await prisma.rideTrip.findMany({
        where: { driverProfileId: profile.id },
        select: { originLabel: true, destinationLabel: true, seatsTotal: true, seatsBooked: true },
      });
      const bookings = await prisma.rideBooking.findMany({
        where: { trip: { driverProfileId: profile.id } },
        select: { status: true, totalAmount: true },
      });
      const earned = bookings.filter((row) => row.status === 'ACCEPTED' || row.status === 'COMPLETED');
      sendData(res, {
        role,
        trips: trips.map((trip) => ({ route: `${trip.originLabel} → ${trip.destinationLabel}`, booked: trip.seatsBooked, total: trip.seatsTotal })),
        bookings: countBy(bookings.map((row) => row.status)),
        income: earned.reduce((sum, row) => sum + Number(row.totalAmount), 0).toFixed(2),
      });
      return;
    }

    if (role === 'RESTAURANT_OWNER') {
      const shops = await prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true } });
      const ids = shops.map((shop) => shop.id);
      const [orders, codes, items] = await Promise.all([
        prisma.order.findMany({ where: { restaurantId: { in: ids }, preview: false }, select: { status: true, total: true, createdAt: true } }),
        prisma.cafeCode.findMany({ where: { offer: { restaurantId: { in: ids } } }, select: { status: true, feeAmount: true, redeemedAt: true } }),
        prisma.orderItem.groupBy({ by: ['titleSnapshot'], where: { order: { restaurantId: { in: ids } } }, _sum: { quantity: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 5 }),
      ]);
      const hours = new Map<number, number>();
      for (const order of orders) hours.set(order.createdAt.getHours(), (hours.get(order.createdAt.getHours()) ?? 0) + 1);
      const redeemed = codes.filter((code) => code.redeemedAt !== null);
      sendData(res, {
        role,
        orders: countBy(orders.map((row) => row.status)),
        revenue: orders.filter((row) => row.status === 'COMPLETED').reduce((sum, row) => sum + Number(row.total), 0).toFixed(2),
        bestSellers: items.map((row) => ({ label: row.titleSnapshot ?? '', count: row._sum.quantity ?? 0 })),
        peakHours: [...hours.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hour, count]) => ({ label: `${String(hour).padStart(2, '0')}:00`, count })),
        codes: { issued: codes.length, used: redeemed.length, fee: redeemed.reduce((sum, code) => sum + Number(code.feeAmount ?? 0), 0).toFixed(2) },
      });
      return;
    }

    sendData(res, { role, none: true });
  }),
);

function countBy(values: string[]): Array<{ status: string; count: number }> {
  const map = new Map<string, number>();
  for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
  return [...map.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);
}
