# Open work

Written down so nothing reads as finished when it is not. Each line is a whole
feature that is missing, not a fragment of one.

## Section 9 — functional gaps still open

Nothing in the product is half-built: every service has its pages, its
provider dashboard and its rules.

## Operations gaps still open

- **Branch protection (GIT-01).** `main` accepts direct pushes. Protecting it
  with "require status checks" — and leaving direct pushes allowed — closes the
  audit item without breaking the way this repository is worked on. It is a
  GitHub setting, so it needs the owner, not a commit.


## Done in section 9

- **Platform content.** About, terms, privacy, refunds and cancellation,
  transport and payment are edited by an admin at `/dashboard/admin` and stored
  in `platform_pages` (`GET /public/pages/:key`, `GET/PUT /admin/pages`), so the
  words change without a release. A page nobody has written keeps the default
  the web app ships with, so no page is ever blank, and a written page replaces
  the default rather than sitting above it. `apps/api/test/pages.mjs`: 11 cases.

- **Restaurant tables.** The owner sets the tables and each one's chairs
  (`GET/PUT /provider/restaurant/tables`), the reservation check reads those
  rows instead of a fixed number, and the check plus the booking that uses it
  run inside one transaction holding a per-restaurant advisory lock, so two
  students asking for the last table cannot both get it.
  `apps/api/test/tables.mjs` covers 14 cases including that race.

- **Image management.** `POST /provider/images` takes a JPEG, PNG or WebP up to
  3 MB as the raw body, checks the leading bytes against the declared type, and
  keeps the bytes in `image_assets` so a deploy cannot lose them;
  `GET /public/images/:id` serves them back with a year-long cache. An address
  on this product can only be attached to a record by the account that uploaded
  it. The unit editor, the shop's logo and cover, and the admin's offer form all
  upload instead of pasting a link. `apps/api/test/images.mjs` covers 17 cases.

- **Housing management.** An owner edits a unit's words, rent, rooms, features
  and photos and takes it off the catalogue or puts it back
  (`PATCH /provider/properties/:id`, `PUT /provider/properties/:id/images`,
  `POST /provider/properties/:id/visibility`), all scoped to the caller's own
  profile. Hiding sets the unit to `UNAVAILABLE`, which the public catalogue
  already excludes, so it leaves the list on the next request.
  `apps/api/test/housing-owner.mjs` covers 19 cases.

- **Contact inbox.** `GET /admin/contact-messages` lists messages and
  `POST /admin/contact-messages/:id/status` answers or closes one, keeping the
  answer in `contact_message_events`. A message opened from a place page
  carries that place in the nullable `contact_messages."restaurantId"`
  (`apps/api/scripts/add-contact-restaurant.sql`); the place's owner reads only
  its own messages at `GET /provider/contact-messages`, and a general message
  stays with the admin. `apps/api/test/inbox.mjs` covers 16 cases.
- **Reviews.** A review can be written after a completed transaction and read
  on the service it belongs to; `apps/api/test/reviews.mjs` covers it.

- **Saved list.** `GET/POST/DELETE /me/favorites`, the save action on the cafes
  page, and the saved list on the student's day page with a remove action.
  `apps/api/test/favorites.mjs` covers it.
