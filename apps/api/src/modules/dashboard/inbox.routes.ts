import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The contact inbox (audit 9). Messages already land in `contact_messages`;
 * what an admin does with one - answered, closed - is kept in its own table so
 * nothing about the message itself is rewritten and the history stays.
 */
export const inboxRouter = Router();
inboxRouter.use(requireAuth, requireRole('ADMIN'));

const TABLE = 'contact_message_events';

/* The table name is a constant in this file, and it is still passed through
   Prisma.raw rather than pasted into a string: nothing here is built by
   concatenation, so no future edit can turn a name into an injection (review,
   22 Dec 2026). */
const ENSURE_STATEMENTS = [
  Prisma.sql`CREATE TABLE IF NOT EXISTS ${Prisma.raw(TABLE)} (
    id         text        PRIMARY KEY,
    message_id text        NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
    status     text        NOT NULL,
    reply      text,
    actor_id   text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  Prisma.sql`CREATE INDEX IF NOT EXISTS ${Prisma.raw(`${TABLE}_message_idx`)} ON ${Prisma.raw(TABLE)} (message_id, created_at)`,
];

type PrismaClientType = NonNullable<ReturnType<typeof getPrisma>>;
let ensured = false;

async function ensure(prisma: PrismaClientType): Promise<void> {
  if (ensured) return;
  for (const statement of ENSURE_STATEMENTS) await prisma.$executeRaw(statement);
  ensured = true;
}

type Row = {
  id: string;
  restaurant_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  topic: string;
  message: string;
  handled_at: Date | null;
  created_at: Date;
  status: string | null;
  reply: string | null;
  replied_at: Date | null;
};

const selectFrom = (where: Prisma.Sql) => Prisma.sql`
  SELECT m.id, m."restaurantId" AS restaurant_id, m."fullName" AS full_name, m.email, m.phone, m.topic, m.message,
         m."handledAt" AS handled_at, m."createdAt" AS created_at,
         COALESCE(e.status, 'NEW') AS status, e.reply, e.created_at AS replied_at
  FROM contact_messages m
  LEFT JOIN LATERAL (
    SELECT status, reply, created_at FROM ${Prisma.raw(TABLE)} ev
    WHERE ev.message_id = m.id ORDER BY ev.created_at DESC LIMIT 1
  ) e ON true
  ${where}
`;

function shape(row: Row) {
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    topic: row.topic,
    message: row.message,
    status: row.status ?? 'NEW',
    reply: row.reply,
    repliedAt: row.replied_at?.toISOString() ?? null,
    handledAt: row.handled_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

/** The business sees only what was written about its own place. */
export const ownerInboxRouter = Router();
ownerInboxRouter.use(requireAuth, requireRole('RESTAURANT_OWNER', 'PROPERTY_OWNER', 'DRIVER'));

ownerInboxRouter.get(
  '/contact-messages',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const places = await prisma.restaurant.findMany({ where: { ownerId: req.auth!.userId }, select: { id: true } });
    if (places.length === 0) {
      sendData(res, { messages: [] });
      return;
    }
    const rows = await prisma.$queryRaw<Row[]>(
      selectFrom(Prisma.sql`WHERE m."restaurantId" = ANY(${places.map((place) => place.id)}) ORDER BY m."createdAt" DESC LIMIT 60`),
    );
    sendData(res, { messages: rows.map(shape) });
  }),
);

inboxRouter.get(
  '/contact-messages',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const status = String(req.query.status ?? 'ALL').toUpperCase();
    const rows = await prisma.$queryRaw<Row[]>(
      selectFrom(
        Prisma.sql`WHERE (${status} = 'ALL' OR COALESCE(e.status, 'NEW') = ${status}) ORDER BY m."createdAt" DESC LIMIT 60`,
      ),
    );
    const counts = await prisma.$queryRaw<Array<{ status: string; count: bigint }>>(
      Prisma.sql`SELECT COALESCE(e.status,'NEW') AS status, count(*)::bigint AS count FROM contact_messages m
       LEFT JOIN LATERAL (SELECT status FROM ${Prisma.raw(TABLE)} ev WHERE ev.message_id = m.id ORDER BY ev.created_at DESC LIMIT 1) e ON true
       GROUP BY 1`,
    );
    sendData(res, {
      messages: rows.map(shape),
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.count)])),
    });
  }),
);

const decideInput = z.object({
  status: z.enum(['NEW', 'REPLIED', 'CLOSED']),
  reply: z.string().trim().max(2000).optional(),
});

inboxRouter.post(
  '/contact-messages/:messageId/status',
  asyncHandler(async (req, res) => {
    const parsed = decideInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);

    const message = await prisma.contactMessage.findUnique({
      where: { id: String(req.params.messageId) },
      select: { id: true, handledAt: true },
    });
    if (!message) throw HttpError.notFound('That message does not exist.');
    const reply = parsed.data.reply?.trim() ?? '';
    if (parsed.data.status === 'REPLIED' && reply.length < 2) {
      throw HttpError.validation([{ path: ['reply'], message: 'Write what you answered.' }]);
    }

    const id = `cme_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO ${Prisma.raw(TABLE)} (id, message_id, status, reply, actor_id)
          VALUES (${id}, ${message.id}, ${parsed.data.status}, ${reply.length > 0 ? reply : null}, ${req.auth!.userId})`,
      );
      /* handledAt marks the moment it left the queue. */
      await tx.contactMessage.update({
        where: { id: message.id },
        data: { handledAt: parsed.data.status === 'NEW' ? null : new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'CONTACT_MESSAGE_STATUS',
          entityType: 'ContactMessage',
          entityId: message.id,
          after: { status: parsed.data.status, reply: reply || null },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
    });
    sendData(res, { message: { id: message.id, status: parsed.data.status, reply: reply || null } });
  }),
);
