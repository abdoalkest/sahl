# Data retention

What SAHL keeps, for how long, and what it never deletes. This is the policy in
words; `scripts/retention.mjs` is the same policy in code, and the two are meant
to move together. Run it without arguments to see what would go, and with
`--apply` to delete.

Two rules sit above every row below:

- **A closed account is erased, not hidden.** Closing an account replaces the
  name, email, phone and password, drops the student details and the avatar,
  deletes the pictures, the verification documents, the sessions, the
  notifications, the favourites and the codes, and keeps the financial record
  pointing at a row that no longer says who it was.
- **A financial record is never deleted.** An order, a reservation, a ride
  booking, a cafe code or a fee is what a shop, a driver or the tax office may
  need to see later, so it stays with its anonymous reference.

| Table | Kept for | Why |
| --- | --- | --- |
| `verification_codes` | 30 days | A code is spent after ten minutes; the row has no value later. |
| `user_sessions` | 30 days after expiry or revocation | A session row carries an address and a device. |
| `notifications` | 180 days | A notice is for the person, not for the record. |
| `image_assets` | 30 days | An uploaded picture nothing points at any more. |
| `reviews` (hidden) | 1 year | Hidden reviews are off the site, and their author asked to be gone. |
| `complaints` | 2 years | Long enough for a dispute to be raised, then gone. |
| `audit_log` | 2 years | The trail is for accountability, not forever. |
| `verification_documents` | Deleted on replacement, and on account closure | The bytes are cleared the moment a document is superseded. |
| `orders`, `order_items` | Forever | The financial record. |
| `reservations` | Forever | The financial record of a table booking. |
| `ride_bookings` | Forever | The financial record of a seat. |
| `cafe_codes` | Forever | The code a cafe is paid for. |
| The anonymised account row | Forever | The reference the financial rows point at. |

## What the account holder can do at any time

- `GET /api/v1/account/data-export` returns everything the platform holds: the
  profile, the orders, bookings, reservations, codes, reviews, favourites,
  complaints, notifications, sessions, listings, the documents on file by name
  and type, and the account's own audit trail.
- `POST /api/v1/account/delete` with `{"confirm":"DELETE"}` erases the account
  as described above and signs every session out.

## Running the cleanup

```
node scripts/retention.mjs           # report only
node scripts/retention.mjs --apply   # delete what the policy says
```

There is no schedule attached to it yet: a hosted cron or a GitHub Actions
schedule can run the `--apply` form once a day, and until one exists the
cleanup is a manual step recorded in `NOTES-NEXT-RUN.md`.
