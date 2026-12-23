-- The three choices a student makes after signing in — "I have a car", "I am
-- looking for a flat", "I saw a good place" — are requests the desk approves,
-- not role switches. Each one is a row with its own state.
CREATE TABLE "student_option_requests" (
  "id"             TEXT        NOT NULL,
  "userId"         TEXT        NOT NULL,
  "kind"           TEXT        NOT NULL,
  "note"           TEXT        NOT NULL,
  "placeName"      TEXT,
  "area"           TEXT,
  "status"         TEXT        NOT NULL DEFAULT 'SUBMITTED',
  "decisionReason" TEXT,
  "decidedAt"      TIMESTAMPTZ(6),
  "handledById"    TEXT,
  "createdAt"      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updatedAt"      TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "student_option_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_option_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "student_option_requests_userId_kind_status_idx" ON "student_option_requests" ("userId", "kind", "status");
CREATE INDEX "student_option_requests_status_createdAt_idx" ON "student_option_requests" ("status", "createdAt");
