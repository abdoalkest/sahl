-- The student discount was the number 10 typed into the front end. It is a
-- platform setting now: one row, one place to change it, and the page reads
-- what the desk set (owner, 23 Dec 2026).
INSERT INTO "platform_settings" ("key", "value", "createdAt", "updatedAt")
VALUES ('student_discount_percent', '10', now(), now())
ON CONFLICT ("key") DO NOTHING;
