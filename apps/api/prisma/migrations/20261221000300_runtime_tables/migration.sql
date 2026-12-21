-- Four tables the API used to create for itself the first time it needed them.
-- A table that only exists because a request happened to arrive is invisible to
-- migrations, to a fresh environment, and to the schema drift check: the code
-- worked on a database that had been used and failed on one that had not. They
-- are created here, and the runtime CREATE ... IF NOT EXISTS calls stay as a
-- safety net for a database restored from an older backup.

-- The hit counter behind the sensitive routes.
CREATE TABLE IF NOT EXISTS "rate_limit_hits" (
  "key"    text        NOT NULL,
  "hit_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "rate_limit_hits_key_hit_idx" ON "rate_limit_hits" ("key", "hit_at");

-- The record that makes a repeated write a replay instead of a second write.
CREATE TABLE IF NOT EXISTS "idempotency_keys" (
  "id"           text        NOT NULL,
  "user_id"      text        NOT NULL,
  "key"          text        NOT NULL,
  "operation"    text        NOT NULL,
  "request_hash" text        NOT NULL,
  "status_code"  integer,
  "response"     jsonb,
  "created_at"   timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  "expires_at"   timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- The pages the admin edits, such as the terms and the privacy policy.
CREATE TABLE IF NOT EXISTS "platform_pages" (
  "key"        text        NOT NULL,
  "title_ar"   text        NOT NULL,
  "title_en"   text        NOT NULL,
  "body_ar"    text        NOT NULL,
  "body_en"    text        NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text,
  CONSTRAINT "platform_pages_pkey" PRIMARY KEY ("key")
);

-- Every status a contact message went through, so the desk can see the history.
CREATE TABLE IF NOT EXISTS "contact_message_events" (
  "id"         text        NOT NULL,
  "message_id" text        NOT NULL,
  "status"     text        NOT NULL,
  "reply"      text,
  "actor_id"   text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "contact_message_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contact_message_events_message_id_fkey" FOREIGN KEY ("message_id")
    REFERENCES "contact_messages" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "contact_message_events_message_idx" ON "contact_message_events" ("message_id", "created_at");
