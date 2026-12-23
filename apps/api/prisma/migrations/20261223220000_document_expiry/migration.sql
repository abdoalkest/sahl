-- A document can expire: an insurance paper, a licence, a lease. The badge a
-- provider carries is only honest while the paper behind it is valid, so the
-- row learns when it stops being (owner, 23 Dec 2026).
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(6);
