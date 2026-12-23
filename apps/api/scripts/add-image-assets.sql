-- Real image uploads (open work item 4). The bytes live in the row: a
-- serverless function has no disk that survives the next request, so an upload
-- is only durable when it is stored with the record it belongs to.
CREATE TABLE IF NOT EXISTS image_assets (
  id          text        PRIMARY KEY,
  "ownerId"   text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text        NOT NULL,
  "mimeType"  text        NOT NULL,
  "sizeBytes" integer     NOT NULL,
  data        bytea       NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS image_assets_owner_created_idx ON image_assets ("ownerId", "createdAt");
