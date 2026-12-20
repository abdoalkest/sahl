# Open work

Written down so nothing reads as finished when it is not. Each line is a whole
feature that is missing, not a fragment of one.

## Section 9 — functional gaps still open

- **Housing management.** A property owner can publish a flat but cannot edit
  its photos, change the rent, or take it off the market from the dashboard.
  The record and the public page exist; the owner's controls do not.
- **Image management.** Nothing in the product uploads an image yet: cafe
  logos, offer photos and property photos are URLs set by seed data. Needs an
  upload route with the same type and size checks the verification documents
  already use, plus the owner-side picker.
- **Restaurant tables.** A restaurant can take table bookings but cannot say
  how many tables it has or how big they are; the booking panel reads whatever
  the seed left. Needs a tables editor and a capacity check at booking time.
- **Platform content.** The legal pages are static text in the web app. An
  admin cannot change the terms or the about text without a deploy.
- **Reviews.** The model exists (`Review`, tied to a completed transaction) but
  there is no route to write one and no place to read one.
- **Contact messages.** The contact form writes `ContactMessage` rows; there is
  no admin screen listing them or marking them handled.

## Done in section 9

- **Saved list.** `GET/POST/DELETE /me/favorites`, the save action on the cafes
  page, and the saved list on the student's day page with a remove action.
  `apps/api/test/favorites.mjs` covers it.
