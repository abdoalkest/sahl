-- Documents move into their own row: a serverless deployment has no writable
-- disk that survives the request that wrote it.
ALTER TABLE "verification_documents" ADD COLUMN "data" BYTEA;
