# Open work

Written down so nothing reads as finished when it is not. Each line is a whole
feature that is missing, not a fragment of one.

## Section 9 — functional gaps still open

- **Image management.** Nothing in the product uploads an image yet: cafe
  logos, offer photos and property photos are URLs set by seed data. Needs an
  upload route with the same type and size checks the verification documents
  already use, plus the owner-side picker.
- **Restaurant tables.** A restaurant can take table bookings but cannot say
  how many tables it has or how big they are; the booking panel reads whatever
  the seed left. Needs a tables editor and a capacity check at booking time.
- **Platform content.** The legal pages are static text in the web app. An
  admin cannot change the terms or the about text without a deploy.

## Done in section 9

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
