-- Package (ج): one conversation per service, a boarding code per seat, the
-- provider's statement lines and payouts, and the student's refund requests.
-- Nothing here moves money; every row is a record.

ALTER TABLE "ride_bookings"
  ADD COLUMN IF NOT EXISTS "boardingCode" TEXT,
  ADD COLUMN IF NOT EXISTS "boardedAt" TIMESTAMP(6),
  ADD COLUMN IF NOT EXISTS "noShowAt" TIMESTAMP(6);
CREATE UNIQUE INDEX IF NOT EXISTS "ride_bookings_boardingCode_key" ON "ride_bookings"("boardingCode");

CREATE TABLE IF NOT EXISTS "service_threads" (
  "id" TEXT PRIMARY KEY,
  "scope" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "providerUserId" TEXT NOT NULL,
  "lastMessageAt" TIMESTAMP(6) NOT NULL DEFAULT now(),
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "service_threads_scope_refId_studentId_key" ON "service_threads"("scope","refId","studentId");
CREATE INDEX IF NOT EXISTS "service_threads_providerUserId_lastMessageAt_idx" ON "service_threads"("providerUserId","lastMessageAt");
CREATE INDEX IF NOT EXISTS "service_threads_studentId_lastMessageAt_idx" ON "service_threads"("studentId","lastMessageAt");

CREATE TABLE IF NOT EXISTS "service_messages" (
  "id" TEXT PRIMARY KEY,
  "threadId" TEXT NOT NULL REFERENCES "service_threads"("id") ON DELETE CASCADE,
  "senderId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "service_messages_threadId_createdAt_idx" ON "service_messages"("threadId","createdAt");

CREATE TABLE IF NOT EXISTS "statement_lines" (
  "id" TEXT PRIMARY KEY,
  "providerUserId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "gross" DECIMAL(12,2) NOT NULL,
  "commission" DECIMAL(12,2) NOT NULL,
  "net" DECIMAL(12,2) NOT NULL,
  "occurredAt" TIMESTAMP(6) NOT NULL,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "statement_lines_kind_refId_key" ON "statement_lines"("kind","refId");
CREATE INDEX IF NOT EXISTS "statement_lines_providerUserId_period_idx" ON "statement_lines"("providerUserId","period");

CREATE TABLE IF NOT EXISTS "payouts" (
  "id" TEXT PRIMARY KEY,
  "providerUserId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'BANK',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now(),
  "paidAt" TIMESTAMP(6)
);
CREATE INDEX IF NOT EXISTS "payouts_providerUserId_period_idx" ON "payouts"("providerUserId","period");

CREATE TABLE IF NOT EXISTS "refund_requests" (
  "id" TEXT PRIMARY KEY,
  "reference" TEXT NOT NULL UNIQUE,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EGP',
  "method" TEXT NOT NULL DEFAULT 'CASH',
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "reason" TEXT NOT NULL,
  "decisionNote" TEXT,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(6),
  "paidAt" TIMESTAMP(6),
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "refund_requests_studentId_createdAt_idx" ON "refund_requests"("studentId","createdAt");
CREATE INDEX IF NOT EXISTS "refund_requests_status_createdAt_idx" ON "refund_requests"("status","createdAt");
