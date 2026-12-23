# Foundation validation

- **Implemented:** responsive homepage with four public service areas; design tokens, UI primitives and five dashboard shells; Express REST skeleton and Prisma schema/migration; separate workflow states and history tables. No marketplace data is seeded.
- **Tested / Passed:** Prisma migration applied to a local, empty PostgreSQL database. The local public home API returned empty collections and health reported its local connection. Type checking passed for all three workspaces.
- **Failed during iteration:** initial migration used mismatched SQL column names and was replaced before release. Initial 390px English render overflowed horizontally; see the final visual check for the retest.
- **Not implemented here:** a real payment provider (orders and bookings record a server-computed total and settle outside the platform), text-message delivery (there is no SMS path by decision), a production deployment and a legal review of the published policies.
- **Tested, 22 Dec 2026:** the suite in `apps/api/test` covers the parts this line used to call untested — role registration and permissions, the verification gate and document handling, transactional bookings and orders, dashboard data and the assistant — at 51 files and 623 checks against an API the suite starts itself on a test database, plus the API and web typecheck, lint and build. Run it with `TEST_DATABASE_URL=… npm test`.
- **Blocked:** Neon credentials and project/branch verification. Local PostgreSQL proof is not evidence that Neon is wired.

The final Chrome capture checked Arabic RTL and English LTR at 390, 768 and 1440 CSS pixels for the homepage, and desktop previews for the component library and each dashboard in both directions. The English mobile overflow measured on the first pass was removed. Screenshots use the empty local database, not Neon. The component gallery uses placeholders only as labeled UI specimens.


## Accounts, 18 Dec 2026

Run against a fresh local PostgreSQL database (`sahl_accounts`) with the API on port 4000 and the web app on 5173.

- `tools/verify-auth.mjs` drives the API directly: registration for all four self-registerable roles, duplicate email and duplicate phone refused with the offending field named, weak password and foreign number refused, wrong password refused, sign-in with a differently-cased email, `/auth/me` closed without a session, a wrong confirmation code refused, the right one accepted and then refused on reuse, resend voiding the previous code, revoking the other session, an unknown address getting the same 202 as a real one, password reset refusing a wrong code then accepting the right one and ending every session, and a password change keeping only the current session. Rows afterwards: one user per role, four email codes, five phone codes, one reset code, seven sessions of which four revoked, one restaurant in `NOT_SUBMITTED`, and scrypt hashes 126 characters long.
- `tools/verify-accounts.mjs` drives the browser: registering a student, confirming both codes from the development note, the student dashboard showing that account, signing out, a guarded dashboard redirecting to sign-in with a `next` parameter, signing in again, another role's dashboard redirecting home, the forgot and reset screens, the old password refused and the new one accepted, every other role signing in to its own dashboard, the admin account signing in, and English on the registration and dashboard screens. 25 screenshots at 390 and 1440 in Arabic plus two in English, all with zero horizontal overflow and zero console errors.
- Cookie check on a real sign-in: `HttpOnly; SameSite=Lax`, and a cross-origin POST with a live cookie is refused with 403.
