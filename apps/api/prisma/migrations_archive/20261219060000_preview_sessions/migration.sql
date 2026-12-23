-- An admin's "look as a student" session: same account, previewed role.
ALTER TABLE "user_sessions" ADD COLUMN "previewRole" "Role";
