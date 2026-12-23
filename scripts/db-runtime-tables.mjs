/**
 * Four tables are written by hand in SQL rather than declared in the Prisma
 * schema: the rate-limit hits, the idempotency keys, the admin-editable pages
 * and the contact-message history. The API used to create them on first use, so
 * a database that had never served a request looked fine while a deployment
 * without the migration would only fail under load. This checks that a database
 * that has just had its migrations applied really has them.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const expected = ['rate_limit_hits', 'rate_limit_counters', 'idempotency_keys', 'platform_pages', 'contact_message_events'];

const rows = await prisma.$queryRaw`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = current_schema() AND table_name = ANY(${expected})
`;
const found = new Set(rows.map((row) => row.table_name));
const missing = expected.filter((name) => !found.has(name));

await prisma.$disconnect();

if (missing.length > 0) {
  console.error(`Missing tables after migrations: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`Runtime tables present: ${expected.join(', ')}`);
